import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyWebsocketEventV2, LambdaFunctionURLEvent } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleGetLeaderboard } from '../lambda/api/get-leaderboard';
import { finalizePartyRound } from '../lambda/game/finalize';
import { handleStart } from '../lambda/websocket/start';
import { handleTap } from '../lambda/websocket/tap';
import { createInMemoryDdb } from './helpers/in-memory-ddb';

const BASE_MS = Date.parse('2026-12-20T20:00:00.000Z');
const FUTURE_TTL = Math.floor(BASE_MS / 1000) + 14_400;

function wsEvent(connectionId: string, body?: string): APIGatewayProxyWebsocketEventV2 {
  return {
    isBase64Encoded: false,
    body,
    requestContext: {
      routeKey: '$default',
      eventType: 'MESSAGE',
      extendedRequestId: 'ext-1',
      requestTime: '20/Dec/2026:20:00:00 +0000',
      messageDirection: 'IN',
      stage: 'prod',
      connectedAt: BASE_MS,
      requestTimeEpoch: BASE_MS,
      requestId: 'req-1',
      messageId: 'msg-1',
      domainName: 'ws123.execute-api.ap-south-1.amazonaws.com',
      connectionId,
      apiId: 'ws123',
    },
  };
}

function splitDdbClient(stateDdb: DynamoDBDocumentClient, lbDdb: DynamoDBDocumentClient): DynamoDBDocumentClient {
  return {
    send: vi.fn(async (cmd: { input?: { TableName?: string } }) =>
      cmd?.input?.TableName === 'Leaderboard' ? lbDdb.send(cmd as never) : stateDdb.send(cmd as never),
    ),
  } as unknown as DynamoDBDocumentClient;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Phase 2A: Continuous token bucket closes minimum-1-per-message loophole', () => {
  it('blocks rapid 5ms message floods at <= 24 taps/sec instead of awarding 1 tap per frame', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const startsAtMs = BASE_MS + 5000;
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
          endsAtEpochMs: startsAtMs + 60_000,
          lastBroadcastAtMs: 0,
          expiresAt: FUTURE_TTL,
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
          expiresAt: FUTURE_TTL,
        },
        'CONN#c-1|META': {
          PK: 'CONN#c-1',
          SK: 'META',
          connectionId: 'c-1',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-1',
          expiresAt: FUTURE_TTL,
        },
      },
    });
    const createSender = () => ({ postToConnection: vi.fn(async () => 'sent' as const) });

    // Flood 100 messages at 5 ms intervals (500 ms total window):
    // Under old "min 1 per message", attacker received 100 taps.
    // Under token bucket: initial 6 + floor(0.495s * 24) = 17 max taps!
    let acceptedCount = 0;
    let rateLimitedCount = 0;
    for (let i = 1; i <= 100; i++) {
      const res = (await handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 6, seq: i })), {
        ddb,
        tableName: 'PartyState',
        createSender,
        now: () => new Date(startsAtMs + i * 5),
      })) as { statusCode: number };
      if (res.statusCode === 200) acceptedCount++;
      if (res.statusCode === 429) rateLimitedCount++;
    }

    const totalScore = store.get('PARTY#p1|PLAYER#u-1')?.score as number;
    expect(totalScore).toBeLessThanOrEqual(18);
    expect(totalScore).toBeGreaterThanOrEqual(16);
    expect(rateLimitedCount).toBeGreaterThan(80);
    expect(acceptedCount + rateLimitedCount).toBe(100);
  });

  it('preserves legitimate 250ms and jittered 100ms+150ms gameplay while blocking zero/negative and full-round excess', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const startsAtMs = BASE_MS + 5000;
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
          endsAtEpochMs: startsAtMs + 60_000,
          lastBroadcastAtMs: 0,
          expiresAt: FUTURE_TTL,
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
          expiresAt: FUTURE_TTL,
        },
        'CONN#c-1|META': {
          PK: 'CONN#c-1',
          SK: 'META',
          connectionId: 'c-1',
          partyId: 'p1',
          groupId: 'g1',
          userId: 'u-1',
          expiresAt: FUTURE_TTL,
        },
      },
    });
    const createSender = () => ({ postToConnection: vi.fn(async () => 'sent' as const) });

    // Zero rejected cleanly.
    const zero = await handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 0, seq: 1 })), {
      ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(startsAtMs + 250),
    });
    expect(zero).toMatchObject({ statusCode: 400 });

    // Legitimate jittery batches: n=3 at +250ms (3 left), then n=3 at +350ms (100ms later: 3 + 2.4 = 5.4 tokens -> accepts all 3!).
    await expect(
      handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 3, seq: 1 })), {
        ddb,
        tableName: 'PartyState',
        createSender,
        now: () => new Date(startsAtMs + 250),
      }),
    ).resolves.toEqual({ statusCode: 200 });
    await expect(
      handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 3, seq: 2 })), {
        ddb,
        tableName: 'PartyState',
        createSender,
        now: () => new Date(startsAtMs + 350),
      }),
    ).resolves.toEqual({ statusCode: 200 });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(6);

    // Near end of round with score already at 60s max (1440), any further batch yields 429 RATE_LIMITED.
    store.set('PARTY#p1|PLAYER#u-1', {
      ...store.get('PARTY#p1|PLAYER#u-1')!,
      score: 1440,
      lastTapAtMs: startsAtMs + 59_000,
      tapTokens: 6,
    });
    const overCeiling = await handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 6, seq: 3 })), {
      ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(startsAtMs + 59_500),
    });
    expect(overCeiling).toMatchObject({ statusCode: 429 });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(1440);
  });
});

describe('Phase 2B: Cumulative, idempotent, race-safe group Leaderboard persistence', () => {
  it('accumulates scores and merges badges across Round 1 and Round 2 without overwriting, while isolating groups', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const stateDb = createInMemoryDdb({
      initial: {
        'PARTY#p1|META': {
          PK: 'PARTY#p1',
          SK: 'META',
          partyId: 'p1',
          groupId: 'g-1',
          status: 'LOBBY',
          round: 0,
          expiresAt: FUTURE_TTL,
        },
        'PARTY#p1|PLAYER#u-1': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-1',
          partyId: 'p1',
          groupId: 'g-1',
          userId: 'u-1',
          connectionId: 'c-1',
          connectionStatus: 'CONNECTED',
          score: 0,
          expiresAt: FUTURE_TTL,
        },
        'PARTY#p1|PLAYER#u-2': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-2',
          partyId: 'p1',
          groupId: 'g-1',
          userId: 'u-2',
          connectionId: 'c-2',
          connectionStatus: 'CONNECTED',
          score: 0,
          expiresAt: FUTURE_TTL,
        },
        'CONN#c-1|META': { PK: 'CONN#c-1', SK: 'META', connectionId: 'c-1', partyId: 'p1', groupId: 'g-1', userId: 'u-1', expiresAt: FUTURE_TTL },
        'CONN#c-2|META': { PK: 'CONN#c-2', SK: 'META', connectionId: 'c-2', partyId: 'p1', groupId: 'g-1', userId: 'u-2', expiresAt: FUTURE_TTL },
      },
    });
    const lbDb = createInMemoryDdb({
      pkField: 'groupId',
      skField: 'userId',
      initial: {
        'g-other|u-1': { groupId: 'g-other', userId: 'u-1', score: 999, badges: ['speed-demon'], updatedAt: 't0' },
      },
    });
    const splitDdb = splitDdbClient(stateDb.ddb, lbDb.ddb);
    const createSender = () => ({ postToConnection: vi.fn(async () => 'sent' as const) });

    // Round 1 start + play: u-1 = 140 (fast-unwrapper), u-2 = 60.
    let timer1!: { round: number; endsAt: string };
    await handleStart(wsEvent('c-1', JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      startTimer: async (i) => {
        timer1 = { round: i.round, endsAt: i.endsAt };
        return 'exec-1';
      },
      now: () => new Date(BASE_MS),
    });
    stateDb.store.set('PARTY#p1|PLAYER#u-1', { ...stateDb.store.get('PARTY#p1|PLAYER#u-1')!, score: 140, tapTokens: 3, lastSeq: 1 });
    stateDb.store.set('PARTY#p1|PLAYER#u-2', { ...stateDb.store.get('PARTY#p1|PLAYER#u-2')!, score: 60 });

    await finalizePartyRound(
      { partyId: 'p1', round: timer1.round, endsAt: timer1.endsAt },
      { ddb: splitDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard', now: () => new Date(BASE_MS + 65_100) },
    );

    expect(lbDb.store.get('g-1|u-1')).toMatchObject({
      score: 140,
      roundsPlayed: 1,
      lastRoundScore: 140,
      badges: ['fast-unwrapper', 'participant'],
    });

    // Round 2 start + play: tapTokens/score reset in PartyState; u-1 = 50, u-2 = 620 (speed-demon + fast-unwrapper).
    let timer2!: { round: number; endsAt: string };
    await handleStart(wsEvent('c-2', JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      startTimer: async (i) => {
        timer2 = { round: i.round, endsAt: i.endsAt };
        return 'exec-2';
      },
      now: () => new Date(BASE_MS + 70_000),
    });
    expect(stateDb.store.get('PARTY#p1|PLAYER#u-1')?.tapTokens).toBeUndefined();

    stateDb.store.set('PARTY#p1|PLAYER#u-1', { ...stateDb.store.get('PARTY#p1|PLAYER#u-1')!, score: 50 });
    stateDb.store.set('PARTY#p1|PLAYER#u-2', { ...stateDb.store.get('PARTY#p1|PLAYER#u-2')!, score: 620 });

    await finalizePartyRound(
      { partyId: 'p1', round: timer2.round, endsAt: timer2.endsAt },
      { ddb: splitDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard', now: () => new Date(BASE_MS + 135_100) },
    );

    // Cumulative group standings preserve Round 1 + Round 2 scores and keep Round 1's fast-unwrapper badge for u-1!
    const lbRes = await handleGetLeaderboard(
      {
        rawPath: '/leaderboard',
        queryStringParameters: { groupId: 'g-1' },
        requestContext: { http: { method: 'GET' } },
      } as unknown as LambdaFunctionURLEvent,
      { ddb: lbDb.ddb, tableName: 'Leaderboard' },
    );
    expect(JSON.parse((lbRes as { body: string }).body)).toEqual({
      groupId: 'g-1',
      entries: [
        { userId: 'u-2', score: 680, badges: ['fast-unwrapper', 'participant', 'speed-demon'] },
        { userId: 'u-1', score: 190, badges: ['fast-unwrapper', 'participant'] },
      ],
    });
    expect(lbDb.store.get('g-1|u-1')?.roundsPlayed).toBe(2);
    // Unrelated group strictly untouched.
    expect(lbDb.store.get('g-other|u-1')?.score).toBe(999);
  });

  it('never double-counts a player score on FINALIZING retry or concurrent group round completion', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const stateDb = createInMemoryDdb({
      initial: {
        'PARTY#p1|META': {
          PK: 'PARTY#p1',
          SK: 'META',
          partyId: 'p1',
          groupId: 'g-1',
          status: 'RUNNING',
          round: 2,
          endsAt: new Date(BASE_MS + 65_000).toISOString(),
          expiresAt: FUTURE_TTL,
        },
        'PARTY#p1|PLAYER#u-1': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-1',
          partyId: 'p1',
          groupId: 'g-1',
          userId: 'u-1',
          score: 100,
          expiresAt: FUTURE_TTL,
        },
        'PARTY#p1|PLAYER#u-2': {
          PK: 'PARTY#p1',
          SK: 'PLAYER#u-2',
          partyId: 'p1',
          groupId: 'g-1',
          userId: 'u-2',
          score: 40,
          expiresAt: FUTURE_TTL,
        },
      },
    });
    const lbDb = createInMemoryDdb({
      pkField: 'groupId',
      skField: 'userId',
      initial: {
        'g-1|u-1': {
          groupId: 'g-1',
          userId: 'u-1',
          score: 50,
          badges: ['participant'],
          roundsPlayed: 1,
          lastRoundKey: 'p1#r1',
          appliedRoundKeys: ['p1#r1'],
          updatedAt: 't1',
        },
      },
    });

    // Inject transient failure on writing u-2 AFTER u-1 cumulative update succeeds.
    let failU2Once = true;
    const flakyDdb = {
      send: vi.fn(async (cmd: { input?: { TableName?: string; Item?: { userId?: string }; Key?: { userId?: string } } }) => {
        if (
          cmd?.input?.TableName === 'Leaderboard' &&
          failU2Once &&
          (cmd.input.Item?.userId === 'u-2' || cmd.input.Key?.userId === 'u-2') &&
          !(cmd instanceof Object && cmd.constructor?.name === 'GetCommand')
        ) {
          failU2Once = false;
          throw new Error('TransientLeaderboardWriteError');
        }
        return cmd?.input?.TableName === 'Leaderboard' ? lbDb.ddb.send(cmd as never) : stateDb.ddb.send(cmd as never);
      }),
    } as unknown as DynamoDBDocumentClient;

    await expect(
      finalizePartyRound(
        { partyId: 'p1', round: 2, endsAt: new Date(BASE_MS + 65_000).toISOString() },
        { ddb: flakyDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard' },
      ),
    ).rejects.toThrow(/TransientLeaderboardWriteError/);

    // u-1 received +100 -> 150 cleanly; retry MUST skip u-1 (no +100 double count!) and finish u-2 (+40).
    expect(lbDb.store.get('g-1|u-1')?.score).toBe(150);

    // Also inject a concurrent update race from another party in g-1 before retry updates u-2 -> retries cleanly and keeps both increments!
    const origLbSend = lbDb.ddb.send as unknown as (cmd: unknown) => Promise<unknown>;
    let injectedRaceOnU2 = false;
    lbDb.store.set('g-1|u-2', {
      groupId: 'g-1',
      userId: 'u-2',
      score: 10,
      badges: ['participant'],
      roundsPlayed: 1,
      lastRoundKey: 'p0#r1',
      appliedRoundKeys: ['p0#r1'],
      updatedAt: 't0',
    });
    const racySplitDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof UpdateCommand && (cmd.input.Key as Record<string, string>)?.userId === 'u-2' && !injectedRaceOnU2) {
          injectedRaceOnU2 = true;
          lbDb.store.set('g-1|u-2', {
            groupId: 'g-1',
            userId: 'u-2',
            score: 35, // concurrent +25 from p0#r2 landed first!
            badges: ['participant'],
            roundsPlayed: 2,
            lastRoundKey: 'p0#r2',
            appliedRoundKeys: ['p0#r1', 'p0#r2'],
            updatedAt: 't0b',
          });
        }
        return (cmd as { input?: { TableName?: string } })?.input?.TableName === 'Leaderboard'
          ? origLbSend(cmd)
          : stateDb.ddb.send(cmd as never);
      }),
    } as unknown as DynamoDBDocumentClient;

    const recovered = await finalizePartyRound(
      { partyId: 'p1', round: 2, endsAt: new Date(BASE_MS + 65_000).toISOString() },
      { ddb: racySplitDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard' },
    );
    expect(recovered.status).toBe('COMPLETED');
    expect(lbDb.store.get('g-1|u-1')?.score).toBe(150); // NOT 250!
    expect(lbDb.store.get('g-1|u-2')?.score).toBe(75); // 10 + 25 concurrent + 40 current = 75!
  });
});
