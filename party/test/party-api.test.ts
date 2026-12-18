import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { LambdaFunctionURLEvent } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleCreateParty, handler as createPartyHandler } from '../lambda/api/create-party';
import { handleGetLeaderboard, handler as leaderboardHandler } from '../lambda/api/get-leaderboard';
import { hashJoinToken, verifyJoinToken } from '../lambda/utils/token-hash';
import { createInMemoryDdb } from './helpers/in-memory-ddb';

const NOW = new Date('2026-12-17T18:00:00.000Z');
const WS_ENDPOINT = 'wss://ws123.execute-api.ap-south-1.amazonaws.com/prod';

function urlEvent(
  method: 'GET' | 'POST',
  rawPath: string,
  body?: unknown,
  queryStringParameters?: Record<string, string>,
): LambdaFunctionURLEvent {
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath,
    rawQueryString: '',
    headers: {},
    queryStringParameters,
    isBase64Encoded: false,
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    requestContext: {
      accountId: '123456789012',
      apiId: 'fn123',
      domainName: 'fn123.lambda-url.ap-south-1.on.aws',
      domainPrefix: 'fn123',
      http: {
        method,
        path: rawPath,
        protocol: 'HTTP/1.1',
        sourceIp: '192.0.2.1',
        userAgent: 'vitest',
      },
      requestId: 'req-1',
      routeKey: '$default',
      stage: '$default',
      time: '17/Dec/2026:18:00:00 +0000',
      timeEpoch: NOW.getTime(),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /party (Party API)', () => {
  it('validates groupId, player count (1..12), duplicate users, and malformed JSON', async () => {
    const { ddb } = createInMemoryDdb();
    const deps = { ddb, tableName: 'PartyState', wsEndpoint: WS_ENDPOINT, now: () => NOW };

    expect(await handleCreateParty(urlEvent('GET', '/party'), deps)).toMatchObject({ statusCode: 404 });
    expect(await handleCreateParty(urlEvent('POST', '/party', '{bad'), deps)).toMatchObject({ statusCode: 400 });
    expect(await handleCreateParty(urlEvent('POST', '/party', { groupId: '../x', playerIds: ['u-1'] }), deps)).toMatchObject({
      statusCode: 400,
    });
    expect(await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-1', playerIds: [] }), deps)).toMatchObject({
      statusCode: 400,
    });
    expect(
      await handleCreateParty(
        urlEvent('POST', '/party', { groupId: 'g-1', playerIds: Array.from({ length: 13 }, (_, i) => `u-${i}`) }),
        deps,
      ),
    ).toMatchObject({ statusCode: 400 });
    expect(
      await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-1', playerIds: ['u-1', 'u-1'] }), deps),
    ).toMatchObject({ statusCode: 400 });
  });

  it('creates party, stores only SHA-256 token hashes in DynamoDB, and never logs raw tokens', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb, store } = createInMemoryDdb();

    const res = (await handleCreateParty(
      urlEvent('POST', '/party', { groupId: 'g-123', playerIds: ['u-1', 'u-2', 'u-3'] }),
      {
        ddb,
        tableName: 'PartyState',
        wsEndpoint: WS_ENDPOINT,
        now: () => NOW,
        generatePartyId: () => 'pty-fixed123',
      },
    )) as { statusCode: number; body: string };

    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body) as {
      gameSessionId: string;
      endpoint: string;
      expiresAt: string;
      playerSessionIds: Record<string, string>;
    };
    expect(body.gameSessionId).toBe('pty-fixed123');
    expect(body.endpoint).toBe(WS_ENDPOINT);
    // Matches backend openParty validation: bare wss:// URL with no query string or fragment.
    expect(body.endpoint).toMatch(/^wss:\/\/[^\s/?#]+(\/[^\s?#]*)?$/);
    expect(Object.keys(body.playerSessionIds)).toEqual(['u-1', 'u-2', 'u-3']);

    // Verify stored records contain only SHA-256 hashes, never raw tokens.
    const serializedStore = JSON.stringify([...store.values()]);
    const logs = logSpy.mock.calls.flat().join(' ');
    for (const userId of ['u-1', 'u-2', 'u-3']) {
      const rawToken = body.playerSessionIds[userId];
      expect(serializedStore).not.toContain(rawToken);
      expect(logs).not.toContain(rawToken);
      const storedPlayer = store.get(`PARTY#pty-fixed123|PLAYER#${userId}`);
      expect(storedPlayer?.tokenHash).toBe(hashJoinToken(rawToken));
      expect(verifyJoinToken(rawToken, storedPlayer?.tokenHash)).toBe(true);
    }
  });

  it('supports idempotent LOBBY retry before join and blocks conflicting or already-joined retries', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb, store } = createInMemoryDdb();
    const deps = {
      ddb,
      tableName: 'PartyState',
      wsEndpoint: WS_ENDPOINT,
      now: () => NOW,
      generatePartyId: () => 'pty-retry1',
    };

    const first = JSON.parse(
      ((await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-1', playerIds: ['u-1', 'u-2'] }), deps)) as { body: string })
        .body,
    );
    const second = JSON.parse(
      ((await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-1', playerIds: ['u-1', 'u-2'] }), deps)) as { body: string })
        .body,
    );
    expect(second.gameSessionId).toBe(first.gameSessionId);
    expect(verifyJoinToken(second.playerSessionIds['u-1'], store.get('PARTY#pty-retry1|PLAYER#u-1')?.tokenHash)).toBe(true);

    // Different player list rejected with 409.
    expect(
      await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-1', playerIds: ['u-1', 'u-3'] }), deps),
    ).toMatchObject({ statusCode: 409 });

    // Once a player connects, retry is rejected with 409 so live seats are not invalidated.
    store.set('PARTY#pty-retry1|PLAYER#u-1', {
      ...store.get('PARTY#pty-retry1|PLAYER#u-1')!,
      connectionStatus: 'CONNECTED',
      connectionId: 'conn-1',
    });
    expect(
      await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-1', playerIds: ['u-1', 'u-2'] }), deps),
    ).toMatchObject({ statusCode: 409 });
  });

  it('prevents duplicate active parties under concurrent POST /party requests', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ddb } = createInMemoryDdb();
    const raced = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof TransactWriteCommand) {
          const err = new Error('Conditional fail');
          err.name = 'TransactionCanceledException';
          throw err;
        }
        return ddb.send(cmd as never);
      }),
    } as unknown as DynamoDBDocumentClient;

    const res = await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-race', playerIds: ['u-1', 'u-2'] }), {
      ddb: raced,
      tableName: 'PartyState',
      wsEndpoint: WS_ENDPOINT,
      now: () => NOW,
    });
    expect(res).toMatchObject({ statusCode: 409 });
  });

  it('supports MOCK=true contract responses and safe 502 wrapper errors', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ddb } = createInMemoryDdb();
    const res = (await handleCreateParty(urlEvent('POST', '/party', { groupId: 'g-m', playerIds: ['u-1', 'u-2'] }), {
      ddb,
      tableName: 'PartyState',
      wsEndpoint: WS_ENDPOINT,
      mock: true,
      now: () => NOW,
    })) as { statusCode: number; body: string };
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body).gameSessionId).toBe('pty-mock-g-m');
    expect(ddb.send).not.toHaveBeenCalled();

    const prevWs = process.env.PARTY_WS_ENDPOINT;
    delete process.env.PARTY_WS_ENDPOINT;
    try {
      expect(await createPartyHandler(urlEvent('POST', '/party', { groupId: 'g-1', playerIds: ['u-1'] }))).toMatchObject({
        statusCode: 502,
      });
      expect(errSpy).toHaveBeenCalled();
    } finally {
      if (prevWs !== undefined) process.env.PARTY_WS_ENDPOINT = prevWs;
    }
  });
});

describe('GET /leaderboard (Party API)', () => {
  it('validates groupId, sorts deterministically with tie-breaking, paginates, and strips internal attributes', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb } = createInMemoryDdb({
      pkField: 'groupId',
      skField: 'userId',
      initial: {
        'g-1|u-c': { groupId: 'g-1', userId: 'u-c', score: 120, badges: ['fast-unwrapper'], partyId: 'pty-1', tokenHash: 'secret' },
        'g-1|u-a': { groupId: 'g-1', userId: 'u-a', score: 120, badges: ['fast-unwrapper'], connectionId: 'conn-1' },
        'g-1|u-b': { groupId: 'g-1', userId: 'u-b', score: 80, badges: ['participant'] },
        'g-2|u-other': { groupId: 'g-2', userId: 'u-other', score: 999, badges: [] },
      },
    });

    // Invalid requests rejected.
    expect(await handleGetLeaderboard(urlEvent('POST', '/leaderboard'), { ddb, tableName: 'LB' })).toMatchObject({ statusCode: 404 });
    expect(await handleGetLeaderboard(urlEvent('GET', '/leaderboard'), { ddb, tableName: 'LB' })).toMatchObject({ statusCode: 400 });
    expect(
      await handleGetLeaderboard(urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-1', nextToken: 'bad' }), {
        ddb,
        tableName: 'LB',
      }),
    ).toMatchObject({ statusCode: 400 });

    // Page 1 (limit=2): u-a (120) before u-c (120) due to tie-break ascending by userId.
    const page1Res = (await handleGetLeaderboard(
      urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-1', limit: '2' }),
      { ddb, tableName: 'LB' },
    )) as { statusCode: number; body: string };
    expect(page1Res.statusCode).toBe(200);
    expect(page1Res.body).not.toContain('tokenHash');
    expect(page1Res.body).not.toContain('connectionId');
    const page1 = JSON.parse(page1Res.body) as { groupId: string; entries: Array<{ userId: string; score: number }>; nextToken?: string };
    expect(page1.entries.map((e) => e.userId)).toEqual(['u-a', 'u-c']);
    expect(page1.nextToken).toBeDefined();

    // Page 2: u-b (80), no nextToken, g-2 excluded.
    const page2Res = (await handleGetLeaderboard(
      urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-1', limit: '2', nextToken: page1.nextToken! }),
      { ddb, tableName: 'LB' },
    )) as { statusCode: number; body: string };
    const page2 = JSON.parse(page2Res.body) as { entries: Array<{ userId: string; score: number }>; nextToken?: string };
    expect(page2.entries).toEqual([{ userId: 'u-b', score: 80, badges: ['participant'] }]);
    expect(page2.nextToken).toBeUndefined();
  });

  it('returns empty entries for a group with no finished rounds, validates groupId/limit/cursor, and strips all cumulative internal fields', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb } = createInMemoryDdb({
      pkField: 'groupId',
      skField: 'userId',
      initial: {
        'g-1|u-1': {
          groupId: 'g-1',
          userId: 'u-1',
          score: 250,
          badges: ['fast-unwrapper', 'participant'],
          partyId: 'pty-2',
          roundsPlayed: 2,
          lastRoundScore: 130,
          lastRoundKey: 'pty-2#r1',
          appliedRoundKeys: ['pty-1#r1', 'pty-2#r1'],
          updatedAt: '2026-12-20T21:00:00.000Z',
          tokenHash: 'hash',
          connectionId: 'conn-1',
        },
      },
    });

    // Empty / unplayed group returns 200 with empty entries array (never null or 404).
    const emptyRes = (await handleGetLeaderboard(
      urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-empty' }),
      { ddb, tableName: 'LB' },
    )) as { statusCode: number; body: string };
    expect(emptyRes.statusCode).toBe(200);
    expect(JSON.parse(emptyRes.body)).toEqual({ groupId: 'g-empty', entries: [] });

    // Invalid groupId and invalid limit bounds rejected cleanly.
    expect(
      await handleGetLeaderboard(urlEvent('GET', '/leaderboard', undefined, { groupId: '../bad' }), { ddb, tableName: 'LB' }),
    ).toMatchObject({ statusCode: 400 });
    for (const badLimit of ['0', '101', '1.5', 'abc']) {
      expect(
        await handleGetLeaderboard(urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-1', limit: badLimit }), {
          ddb,
          tableName: 'LB',
        }),
      ).toMatchObject({ statusCode: 400 });
    }

    // Cursor minted for g-1 is rejected when replayed against g-other.
    const validCursor = Buffer.from(JSON.stringify({ groupId: 'g-1', offset: 1 }), 'utf8').toString('base64url');
    const tamperedCursorRes = (await handleGetLeaderboard(
      urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-other', nextToken: validCursor }),
      { ddb, tableName: 'LB' },
    )) as { statusCode: number; body: string };
    expect(tamperedCursorRes.statusCode).toBe(400);
    expect(JSON.parse(tamperedCursorRes.body).code).toBe('INVALID_CURSOR');

    // Serialized response exposes strictly { groupId, entries: [{ userId, score, badges }] } and no internal attributes.
    const validRes = (await handleGetLeaderboard(
      urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-1', limit: '100' }),
      { ddb, tableName: 'LB' },
    )) as { statusCode: number; body: string };
    expect(validRes.statusCode).toBe(200);
    for (const hidden of ['partyId', 'roundsPlayed', 'lastRoundScore', 'lastRoundKey', 'appliedRoundKeys', 'updatedAt', 'tokenHash', 'connectionId']) {
      expect(validRes.body).not.toContain(hidden);
    }
    const parsed = JSON.parse(validRes.body) as { groupId: string; entries: Array<Record<string, unknown>> };
    expect(parsed).toEqual({
      groupId: 'g-1',
      entries: [{ userId: 'u-1', score: 250, badges: ['fast-unwrapper', 'participant'] }],
    });
    expect(Object.keys(parsed.entries[0]).sort()).toEqual(['badges', 'score', 'userId']);

    // MOCK=true also adheres to the exact response contract.
    const mockRes = (await handleGetLeaderboard(
      urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-mock' }),
      { ddb, tableName: 'LB', mock: true },
    )) as { statusCode: number; body: string };
    expect(mockRes.statusCode).toBe(200);
    expect(JSON.parse(mockRes.body)).toMatchObject({ groupId: 'g-mock', entries: expect.any(Array) });
  });

  it('returns 502 safely when LEADERBOARD_TABLE env var is unset', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const prev = process.env.LEADERBOARD_TABLE;
    delete process.env.LEADERBOARD_TABLE;
    try {
      expect(
        await leaderboardHandler(urlEvent('GET', '/leaderboard', undefined, { groupId: 'g-1' })),
      ).toMatchObject({ statusCode: 502 });
      expect(errSpy).toHaveBeenCalled();
    } finally {
      if (prev !== undefined) process.env.LEADERBOARD_TABLE = prev;
    }
  });
});
