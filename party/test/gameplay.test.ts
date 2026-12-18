import type { APIGatewayProxyWebsocketEventV2, LambdaFunctionURLEvent } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleCreateParty } from '../lambda/api/create-party';
import { handleGetLeaderboard } from '../lambda/api/get-leaderboard';
import { authorizeConnect } from '../lambda/authorizer/connect';
import { finalizePartyRound } from '../lambda/game/finalize';
import { calculatePartyResults, sortLeaderboardEntries } from '../lambda/game/scoring';
import { broadcastToParty } from '../lambda/utils/broadcast';
import { handleConnect } from '../lambda/websocket/connect';
import { handleDisconnect } from '../lambda/websocket/disconnect';
import { handleStart } from '../lambda/websocket/start';
import { handleSync } from '../lambda/websocket/sync';
import { handleTap } from '../lambda/websocket/tap';
import { createInMemoryDdb } from './helpers/in-memory-ddb';

const BASE_MS = Date.parse('2026-12-17T20:00:00.000Z');

function wsMsgEvent(
  connectionId: string,
  body?: string,
  authorizer?: Record<string, string>,
): APIGatewayProxyWebsocketEventV2 & {
  requestContext: APIGatewayProxyWebsocketEventV2['requestContext'] & { authorizer?: Record<string, string> };
} {
  return {
    isBase64Encoded: false,
    body,
    requestContext: {
      routeKey: '$default',
      eventType: 'MESSAGE',
      extendedRequestId: 'ext-1',
      requestTime: '17/Dec/2026:20:00:00 +0000',
      messageDirection: 'IN',
      stage: 'prod',
      connectedAt: BASE_MS,
      requestTimeEpoch: BASE_MS,
      requestId: 'req-1',
      messageId: 'msg-1',
      domainName: 'ws123.execute-api.ap-south-1.amazonaws.com',
      connectionId,
      apiId: 'ws123',
      ...(authorizer ? { authorizer } : {}),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Scoring & badge rules', () => {
  it('ranks deterministically, handles ties fairly, and handles zero-score rounds', () => {
    const tied = calculatePartyResults([
      { PK: 'PARTY#p', SK: 'PLAYER#u-b', partyId: 'p', groupId: 'g', userId: 'u-b', tokenHash: 'h', connectionStatus: 'CONNECTED', score: 610, createdAt: '', updatedAt: '', expiresAt: 1 },
      { PK: 'PARTY#p', SK: 'PLAYER#u-a', partyId: 'p', groupId: 'g', userId: 'u-a', tokenHash: 'h', connectionStatus: 'CONNECTED', score: 610, createdAt: '', updatedAt: '', expiresAt: 1 },
      { PK: 'PARTY#p', SK: 'PLAYER#u-c', partyId: 'p', groupId: 'g', userId: 'u-c', tokenHash: 'h', connectionStatus: 'CONNECTED', score: 25, createdAt: '', updatedAt: '', expiresAt: 1 },
    ]);
    expect(tied.winner).toBe('u-a');
    expect(tied.tiedWinners).toEqual(['u-a', 'u-b']);
    expect(tied.entries[0].badges).toEqual(['fast-unwrapper', 'participant', 'speed-demon']);
    expect(tied.entries[1].badges).toEqual(['fast-unwrapper', 'participant', 'speed-demon']);
    expect(tied.entries[2].badges).toEqual(['participant']);

    const zero = calculatePartyResults([
      { PK: 'PARTY#p', SK: 'PLAYER#u-1', partyId: 'p', groupId: 'g', userId: 'u-1', tokenHash: 'h', connectionStatus: 'CONNECTED', score: 0, createdAt: '', updatedAt: '', expiresAt: 1 },
    ]);
    expect(zero.winner).toBeNull();
    expect(zero.entries[0].badges).toEqual([]);

    expect(
      sortLeaderboardEntries([
        { userId: 'u-z', score: 50, badges: [] },
        { userId: 'u-a', score: 50, badges: [] },
      ]).map((e) => e.userId),
    ).toEqual(['u-a', 'u-z']);
  });
});

describe('Bounded broadcasting & partial failures', () => {
  it('bounds concurrency, isolates failing sockets, and cleans up GoneException without losing newer connections', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ddb, store } = createInMemoryDdb({
      initial: {
        'CONN#c-gone|META': { PK: 'CONN#c-gone', SK: 'META', connectionId: 'c-gone', partyId: 'p', groupId: 'g', userId: 'u-2', expiresAt: 9999999999 },
        'PARTY#p|PLAYER#u-2': { PK: 'PARTY#p', SK: 'PLAYER#u-2', partyId: 'p', groupId: 'g', userId: 'u-2', connectionId: 'c-newer', connectionStatus: 'CONNECTED', expiresAt: 9999999999 },
      },
    });

    let inFlight = 0;
    let maxInFlight = 0;
    const sender = {
      postToConnection: vi.fn(async (cid: string) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((r) => setTimeout(r, 5));
        inFlight--;
        if (cid === 'c-gone') return 'gone' as const;
        if (cid === 'c-err') throw new Error('NetworkBlip');
        return 'sent' as const;
      }),
    };

    const players = ['c-1', 'c-gone', 'c-err', 'c-4', 'c-5'].map((cid, i) => ({
      PK: 'PARTY#p' as const,
      SK: `PLAYER#u-${i + 1}` as const,
      partyId: 'p',
      groupId: 'g',
      userId: `u-${i + 1}`,
      tokenHash: 'h',
      connectionId: cid,
      connectionStatus: 'CONNECTED' as const,
      createdAt: '',
      updatedAt: '',
      expiresAt: 9999999999,
    }));

    const summary = await broadcastToParty({
      players,
      payload: { type: 'lobby' },
      sender,
      ddb,
      tableName: 'PartyState',
      nowIso: new Date(BASE_MS).toISOString(),
      concurrency: 2,
    });

    expect(maxInFlight).toBeLessThanOrEqual(2);
    expect(summary).toEqual({ total: 5, sent: 3, gone: 1, failed: 1 });
    expect(store.has('CONN#c-gone|META')).toBe(false);
    // Newer connection on u-2 preserved!
    expect(store.get('PARTY#p|PLAYER#u-2')?.connectionId).toBe('c-newer');
  });
});

describe('start & tap route edge cases', () => {
  it('enforces minimum 2 connected players, prevents duplicate starts, and rolls back on SFN failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb, store } = createInMemoryDdb({
      initial: {
        'PARTY#p1|META': { PK: 'PARTY#p1', SK: 'META', partyId: 'p1', groupId: 'g1', status: 'LOBBY', round: 0, expiresAt: 9999999999 },
        'PARTY#p1|PLAYER#u-1': { PK: 'PARTY#p1', SK: 'PLAYER#u-1', partyId: 'p1', groupId: 'g1', userId: 'u-1', connectionId: 'c-1', connectionStatus: 'CONNECTED', expiresAt: 9999999999 },
        'PARTY#p1|PLAYER#u-2': { PK: 'PARTY#p1', SK: 'PLAYER#u-2', partyId: 'p1', groupId: 'g1', userId: 'u-2', connectionStatus: 'PENDING', expiresAt: 9999999999 },
        'CONN#c-1|META': { PK: 'CONN#c-1', SK: 'META', connectionId: 'c-1', partyId: 'p1', groupId: 'g1', userId: 'u-1', expiresAt: 9999999999 },
      },
    });
    const frames: unknown[] = [];
    const createSender = () => ({
      postToConnection: vi.fn(async (_cid: string, data: unknown) => {
        frames.push(data);
        return 'sent' as const;
      }),
    });

    // < 2 connected players fails with 409 NOT_ENOUGH_PLAYERS.
    const notEnough = await handleStart(wsMsgEvent('c-1', JSON.stringify({ action: 'start' })), {
      ddb,
      tableName: 'S',
      createSender,
      startTimer: vi.fn(),
      now: () => new Date(BASE_MS),
    });
    expect(notEnough).toMatchObject({ statusCode: 409 });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'NOT_ENOUGH_PLAYERS' });

    // Connect second player; simulate Step Functions failure -> rolls back to LOBBY.
    store.set('PARTY#p1|PLAYER#u-2', { ...store.get('PARTY#p1|PLAYER#u-2')!, connectionId: 'c-2', connectionStatus: 'CONNECTED' });
    store.set('CONN#c-2|META', { PK: 'CONN#c-2', SK: 'META', connectionId: 'c-2', partyId: 'p1', groupId: 'g1', userId: 'u-2', expiresAt: 9999999999 });

    const sfnFail = await handleStart(wsMsgEvent('c-1', JSON.stringify({ action: 'start' })), {
      ddb,
      tableName: 'S',
      createSender,
      startTimer: vi.fn().mockRejectedValue(new Error('SfnDown')),
      now: () => new Date(BASE_MS),
    });
    expect(sfnFail).toMatchObject({ statusCode: 502 });
    expect(store.get('PARTY#p1|META')?.status).toBe('LOBBY');

    // Now start succeeds; duplicate start returns 409 ROUND_ALREADY_STARTED.
    const ok = await handleStart(wsMsgEvent('c-1', JSON.stringify({ action: 'start' })), {
      ddb,
      tableName: 'S',
      createSender,
      startTimer: vi.fn().mockResolvedValue('arn:aws:states:ap-south-1:123:execution:t:1'),
      now: () => new Date(BASE_MS),
    });
    expect(ok).toEqual({ statusCode: 200 });
    expect(store.get('PARTY#p1|META')).toMatchObject({
      status: 'RUNNING',
      startsAtEpochMs: BASE_MS + 5000,
      endsAtEpochMs: BASE_MS + 65_000,
    });

    const dup = await handleStart(wsMsgEvent('c-2', JSON.stringify({ action: 'start' })), {
      ddb,
      tableName: 'S',
      createSender,
      startTimer: vi.fn(),
      now: () => new Date(BASE_MS + 1000),
    });
    expect(dup).toMatchObject({ statusCode: 409 });
  });

  it('validates tap window, tap cap (6), elapsed-time jitter cap, negative/fractional values, sequence replay, and 250ms throttling', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const startsAtMs = BASE_MS + 5000;
    const endsAtMs = startsAtMs + 60_000;
    const { ddb, store } = createInMemoryDdb({
      initial: {
        'PARTY#p1|META': {
          PK: 'PARTY#p1',
          SK: 'META',
          partyId: 'p1',
          groupId: 'g1',
          status: 'RUNNING',
          round: 1,
          startsAtEpochMs: startsAtMs,
          endsAtEpochMs: endsAtMs,
          lastBroadcastAtMs: 0,
          expiresAt: 9999999999,
        },
        'PARTY#p1|PLAYER#u-1': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-1',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-1',
          connectionId: 'c-1',
          connectionStatus: 'CONNECTED',
          score: 0,
          lastSeq: 0,
          expiresAt: 9999999999,
        },
        'CONN#c-1|META': { PK: 'CONN#c-1', SK: 'META', connectionId: 'c-1', partyId: 'p1', groupId: 'g1', userId: 'u-1', expiresAt: 9999999999 },
      },
    });
    const frames: Array<{ type: string; code?: string; scores?: Record<string, number> }> = [];
    const createSender = () => ({
      postToConnection: vi.fn(async (_cid: string, data: unknown) => {
        frames.push(data as { type: string; code?: string; scores?: Record<string, number> });
        return 'sent' as const;
      }),
    });

    // Before startsAt rejected.
    await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 2, seq: 1 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(startsAtMs - 100),
    });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'ROUND_NOT_STARTED' });

    // After endsAt rejected.
    await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 2, seq: 1 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(endsAtMs + 100),
    });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'ROUND_ENDED' });

    // Invalid (fractional / negative) rejected.
    await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 1.5, seq: 1 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(startsAtMs + 1000),
    });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'INVALID_TAP' });

    await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: -3, seq: 1 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(startsAtMs + 1000),
    });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'INVALID_TAP' });

    // Valid tap with n=20 is capped at 6 and broadcasts progress.
    await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 20, seq: 1 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(startsAtMs + 1000),
    });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(6);
    expect(frames.at(-1)).toMatchObject({ type: 'progress', scores: { 'u-1': 6 } });

    // Rapid spam 40ms later after emptying the 6-tap bucket yields <1 refilled token -> 429 RATE_LIMITED (zero extra taps).
    const countAfterFirst = frames.length;
    const rapidBurst = await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 6, seq: 2 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(startsAtMs + 1040),
    });
    expect(rapidBurst).toMatchObject({ statusCode: 429 });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(6);
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'RATE_LIMITED' });

    // Jittery batch 200ms after first tap (at +1200ms) has floor(0.2 * 24) = 4 tokens available -> accepted, broadcast still throttled.
    const throttledOk = await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 4, seq: 2 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(startsAtMs + 1200),
    });
    expect(throttledOk).toEqual({ statusCode: 200 });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(10);
    expect(frames.length).toBe(countAfterFirst + 1); // Only the 429 error frame; progress still throttled.

    // Replay seq <= 2 rejected.
    const replay = await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 3, seq: 2 })), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(startsAtMs + 1500),
    });
    expect(replay).toMatchObject({ statusCode: 409 });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'DUPLICATE_SEQ' });
  });

  it('supports sync for joining/reconnecting players across LOBBY, RUNNING, and COMPLETED', async () => {
    const { ddb, store } = createInMemoryDdb({
      initial: {
        'PARTY#p1|META': {
          PK: 'PARTY#p1',
          SK: 'META',
          partyId: 'p1',
          groupId: 'g1',
          status: 'LOBBY',
          round: 0,
          expiresAt: 9999999999,
        },
        'PARTY#p1|PLAYER#u-1': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-1',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-1',
          connectionId: 'c-1',
          connectionStatus: 'CONNECTED',
          score: 0,
          expiresAt: 9999999999,
        },
        'PARTY#p1|PLAYER#u-2': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-2',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-2',
          connectionStatus: 'PENDING',
          score: 0,
          expiresAt: 9999999999,
        },
        'CONN#c-1|META': {
          PK: 'CONN#c-1',
          SK: 'META',
          connectionId: 'c-1',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-1',
          expiresAt: 9999999999,
        },
      },
    });
    const delivered: Array<{ cid: string; data: unknown }> = [];
    const createSender = () => ({
      postToConnection: vi.fn(async (cid: string, data: unknown) => {
        delivered.push({ cid, data });
        return 'sent' as const;
      }),
    });

    // LOBBY -> sends lobby snapshot directly to caller.
    await expect(
      handleSync(wsMsgEvent('c-1', JSON.stringify({ action: 'sync' })), {
        ddb,
        tableName: 'S',
        createSender,
        now: () => new Date(BASE_MS),
      }),
    ).resolves.toEqual({ statusCode: 200 });
    expect(delivered).toHaveLength(1);
    expect(delivered[0]).toMatchObject({
      cid: 'c-1',
      data: {
        type: 'lobby',
        players: [
          { userId: 'u-1', connected: true },
          { userId: 'u-2', connected: false },
        ],
      },
    });

    // RUNNING -> sends lobby + countdown + progress.
    delivered.length = 0;
    store.set('PARTY#p1|META', {
      ...store.get('PARTY#p1|META')!,
      status: 'RUNNING',
      round: 1,
      startsAt: new Date(BASE_MS + 5000).toISOString(),
      endsAt: new Date(BASE_MS + 65_000).toISOString(),
    });
    store.set('PARTY#p1|PLAYER#u-1', { ...store.get('PARTY#p1|PLAYER#u-1')!, score: 18 });
    await handleSync(wsMsgEvent('c-1', ''), {
      ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(BASE_MS + 10_000),
    });
    expect(delivered.map((d) => (d.data as { type: string }).type)).toEqual(['lobby', 'countdown', 'progress']);
    expect(delivered[2].data).toMatchObject({ type: 'progress', round: 1, scores: { 'u-1': 18, 'u-2': 0 } });
  });

  it('allows restarting a new round from COMPLETED and resets player score/seq/lastTapAtMs atomically', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const stateDb = createInMemoryDdb({
      initial: {
        'PARTY#p1|META': {
          PK: 'PARTY#p1',
          SK: 'META',
          partyId: 'p1',
          groupId: 'g1',
          status: 'COMPLETED',
          round: 1,
          winnerId: 'u-1',
          expiresAt: 9999999999,
        },
        'PARTY#p1|PLAYER#u-1': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-1',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-1',
          connectionId: 'c-1',
          connectionStatus: 'CONNECTED',
          score: 50,
          lastSeq: 9,
          lastTapAtMs: BASE_MS - 1000,
          badges: ['fast-unwrapper'],
          expiresAt: 9999999999,
        },
        'PARTY#p1|PLAYER#u-2': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-2',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-2',
          connectionId: 'c-2',
          connectionStatus: 'CONNECTED',
          score: 20,
          lastSeq: 4,
          expiresAt: 9999999999,
        },
        'CONN#c-1|META': { PK: 'CONN#c-1', SK: 'META', connectionId: 'c-1', partyId: 'p1', groupId: 'g1', userId: 'u-1', expiresAt: 9999999999 },
        'CONN#c-2|META': { PK: 'CONN#c-2', SK: 'META', connectionId: 'c-2', partyId: 'p1', groupId: 'g1', userId: 'u-2', expiresAt: 9999999999 },
      },
    });
    const frames: unknown[] = [];
    const createSender = () => ({
      postToConnection: vi.fn(async (_cid: string, data: unknown) => {
        frames.push(data);
        return 'sent' as const;
      }),
    });

    const startRes = await handleStart(wsMsgEvent('c-2', JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: 'S',
      createSender,
      startTimer: vi.fn().mockResolvedValue('arn:aws:states:ap-south-1:123:execution:r:2'),
      now: () => new Date(BASE_MS),
    });
    expect(startRes).toEqual({ statusCode: 200 });
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'RUNNING', round: 2 });
    expect(stateDb.store.get('PARTY#p1|PLAYER#u-1')).toMatchObject({ score: 0 });
    expect(stateDb.store.get('PARTY#p1|PLAYER#u-1')?.lastSeq).toBeUndefined();
    expect(stateDb.store.get('PARTY#p1|PLAYER#u-1')?.lastTapAtMs).toBeUndefined();
    expect(frames.at(-1)).toMatchObject({ type: 'countdown', round: 2 });

    // Player u-1 can tap with fresh seq=1 in round 2!
    const round2Tap = await handleTap(wsMsgEvent('c-1', JSON.stringify({ action: 'tap', n: 4, seq: 1 })), {
      ddb: stateDb.ddb,
      tableName: 'S',
      createSender,
      now: () => new Date(BASE_MS + 6000),
    });
    expect(round2Tap).toEqual({ statusCode: 200 });
    expect(stateDb.store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(4);
  });
});

describe('Mocked end-to-end live party integration (mocked AWS SDK)', () => {
  it('runs POST /party -> $connect -> start -> tap -> reconnect/disconnect -> Step Functions finalize (with duplicate guard) -> GET /leaderboard', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const stateDb = createInMemoryDdb();
    const lbDb = createInMemoryDdb({ pkField: 'groupId', skField: 'userId' });

    const deliveredByConn = new Map<string, unknown[]>();
    const closedSockets: string[] = [];
    const createSender = () => ({
      postToConnection: vi.fn(async (cid: string, payload: unknown) => {
        const list = deliveredByConn.get(cid) ?? [];
        list.push(payload);
        deliveredByConn.set(cid, list);
        return 'sent' as const;
      }),
      deleteConnection: vi.fn(async (cid: string) => {
        closedSockets.push(cid);
        return 'deleted' as const;
      }),
    });

    // 1. POST /party creates party and 128-bit tokens for u-1, u-2, u-3.
    const createRes = (await handleCreateParty(
      {
        version: '2.0',
        routeKey: '$default',
        rawPath: '/party',
        rawQueryString: '',
        headers: {},
        isBase64Encoded: false,
        body: JSON.stringify({ groupId: 'g-e2e', playerIds: ['u-1', 'u-2', 'u-3'] }),
        requestContext: {
          accountId: '123456789012',
          apiId: 'fn1',
          domainName: 'fn1.lambda-url.ap-south-1.on.aws',
          domainPrefix: 'fn1',
          http: { method: 'POST', path: '/party', protocol: 'HTTP/1.1', sourceIp: '192.0.2.1', userAgent: 'vitest' },
          requestId: 'r1',
          routeKey: '$default',
          stage: '$default',
          time: '',
          timeEpoch: BASE_MS,
        },
      } as LambdaFunctionURLEvent,
      {
        ddb: stateDb.ddb,
        tableName: 'PartyState',
        wsEndpoint: 'wss://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        now: () => new Date(BASE_MS),
        generatePartyId: () => 'pty-e2e',
      },
    )) as { statusCode: number; body: string };
    expect(createRes.statusCode).toBe(200);
    const created = JSON.parse(createRes.body) as { gameSessionId: string; playerSessionIds: Record<string, string> };

    // 2. Authorizer validates u-1 and u-2 tokens; both $connect.
    const auth1 = await authorizeConnect(
      {
        type: 'REQUEST',
        methodArn: 'arn:aws:execute-api:ap-south-1:123456789012:ws123/prod/$connect',
        resource: '$connect',
        path: '$connect',
        httpMethod: 'GET',
        headers: {},
        multiValueHeaders: {},
        pathParameters: null,
        queryStringParameters: { party: created.gameSessionId, token: created.playerSessionIds['u-1'] },
        multiValueQueryStringParameters: null,
        stageVariables: null,
        requestContext: {} as never,
      },
      { ddb: stateDb.ddb, tableName: 'PartyState', nowSeconds: () => Math.floor(BASE_MS / 1000) },
    );
    expect(auth1.policyDocument.Statement[0].Effect).toBe('Allow');

    const auth2 = await authorizeConnect(
      {
        type: 'REQUEST',
        methodArn: 'arn:aws:execute-api:ap-south-1:123456789012:ws123/prod/$connect',
        resource: '$connect',
        path: '$connect',
        httpMethod: 'GET',
        headers: {},
        multiValueHeaders: {},
        pathParameters: null,
        queryStringParameters: { party: created.gameSessionId, token: created.playerSessionIds['u-2'] },
        multiValueQueryStringParameters: null,
        stageVariables: null,
        requestContext: {} as never,
      },
      { ddb: stateDb.ddb, tableName: 'PartyState', nowSeconds: () => Math.floor(BASE_MS / 1000) },
    );
    expect(auth2.policyDocument.Statement[0].Effect).toBe('Allow');

    await handleConnect(wsMsgEvent('conn-u1', undefined, auth1.context as Record<string, string>), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      now: () => new Date(BASE_MS + 1000),
      createSender,
    });
    await handleConnect(wsMsgEvent('conn-u2-a', undefined, auth2.context as Record<string, string>), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      now: () => new Date(BASE_MS + 2000),
      createSender,
    });
    // conn-u1 received lobby broadcast when u-2 joined.
    expect(deliveredByConn.get('conn-u1')?.some((m) => (m as { type: string }).type === 'lobby')).toBe(true);

    // 3. u-1 starts the round -> Step Functions timer scheduled.
    let timerInput: { gameSessionId: string; round: number; endsAt: string } | undefined;
    const startRes = await handleStart(wsMsgEvent('conn-u1', JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(BASE_MS + 3000),
      startTimer: async (input) => {
        timerInput = { gameSessionId: input.gameSessionId, round: input.round, endsAt: input.endsAt };
        return 'arn:aws:states:ap-south-1:123456789012:execution:timer:e2e';
      },
    });
    expect(startRes).toEqual({ statusCode: 200 });
    expect(timerInput).toMatchObject({ gameSessionId: 'pty-e2e', round: 1 });

    // 4. u-1 taps (5); u-2 reconnects onto conn-u2-b mid-round, taps (6), old socket blocked; u-3 never joined.
    const roundStartMs = BASE_MS + 8000;
    await handleTap(wsMsgEvent('conn-u1', JSON.stringify({ action: 'tap', n: 5, seq: 1 })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(roundStartMs + 500),
    });

    await handleConnect(wsMsgEvent('conn-u2-b', undefined, auth2.context as Record<string, string>), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      now: () => new Date(roundStartMs + 1000),
      createSender,
    });
    expect(closedSockets).toContain('conn-u2-a');
    const oldSocketTap = await handleTap(wsMsgEvent('conn-u2-a', JSON.stringify({ action: 'tap', n: 3, seq: 1 })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(roundStartMs + 1200),
    });
    expect(oldSocketTap).toMatchObject({ statusCode: 403 });

    await handleTap(wsMsgEvent('conn-u2-b', JSON.stringify({ action: 'tap', n: 6, seq: 1 })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(roundStartMs + 1500),
    });

    // u-1 disconnects before finalization; u-2-b still gets final results!
    await handleDisconnect(wsMsgEvent('conn-u1'), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      now: () => new Date(roundStartMs + 2000),
      createSender,
    });

    // 5. Timer expires -> finalizePartyRound runs, then a duplicate execution is safely idempotent.
    const fin1 = await finalizePartyRound(
      { gameSessionId: timerInput!.gameSessionId, round: timerInput!.round, endsAt: timerInput!.endsAt },
      {
        ddb: {
          send: vi.fn((cmd: unknown) => {
            const input = (cmd as { input?: { TableName?: string } }).input;
            if (input?.TableName === 'Leaderboard') return lbDb.ddb.send(cmd as never);
            return stateDb.ddb.send(cmd as never);
          }),
        } as never,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender,
        now: () => new Date(roundStartMs + 60_100),
      },
    );
    expect(fin1).toMatchObject({ status: 'COMPLETED', round: 1, winner: 'u-2', broadcastRetried: false });
    expect(deliveredByConn.get('conn-u2-b')?.some((m) => (m as { type: string }).type === 'results')).toBe(true);

    const fin2 = await finalizePartyRound(
      { gameSessionId: timerInput!.gameSessionId, round: timerInput!.round, endsAt: timerInput!.endsAt },
      {
        ddb: stateDb.ddb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender,
        now: () => new Date(roundStartMs + 60_500),
      },
    );
    expect(fin2).toMatchObject({ status: 'ALREADY_COMPLETED', round: 1, winner: 'u-2', broadcastRetried: false });

    // 6. GET /leaderboard returns persisted ranked standings.
    const lbRes = (await handleGetLeaderboard(
      {
        version: '2.0',
        routeKey: '$default',
        rawPath: '/leaderboard',
        rawQueryString: 'groupId=g-e2e',
        headers: {},
        queryStringParameters: { groupId: 'g-e2e' },
        isBase64Encoded: false,
        requestContext: {
          accountId: '123456789012',
          apiId: 'fn2',
          domainName: 'fn2.lambda-url.ap-south-1.on.aws',
          domainPrefix: 'fn2',
          http: { method: 'GET', path: '/leaderboard', protocol: 'HTTP/1.1', sourceIp: '192.0.2.1', userAgent: 'vitest' },
          requestId: 'r2',
          routeKey: '$default',
          stage: '$default',
          time: '',
          timeEpoch: BASE_MS,
        },
      } as LambdaFunctionURLEvent,
      { ddb: lbDb.ddb, tableName: 'Leaderboard' },
    )) as { statusCode: number; body: string };
    expect(lbRes.statusCode).toBe(200);
    expect(JSON.parse(lbRes.body)).toEqual({
      groupId: 'g-e2e',
      entries: [
        { userId: 'u-2', score: 6, badges: ['fast-unwrapper', 'participant'] },
        { userId: 'u-1', score: 5, badges: ['participant'] },
        { userId: 'u-3', score: 0, badges: [] },
      ],
    });
  });
});
