import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BroadcastIncompleteError,
  finalizePartyRound,
  handler as finalizeHandler,
  recordFinalizeFailure,
} from '../lambda/game/finalize';
import { handleStart } from '../lambda/websocket/start';
import { handleSync } from '../lambda/websocket/sync';
import { handleTap } from '../lambda/websocket/tap';
import { createInMemoryDdb } from './helpers/in-memory-ddb';

const BASE_MS = Date.parse('2026-12-18T10:00:00.000Z');
const FUTURE_TTL = 9_999_999_999;

function wsEvent(connectionId: string, body?: string): APIGatewayProxyWebsocketEventV2 {
  return {
    isBase64Encoded: false,
    body,
    requestContext: {
      routeKey: '$default',
      eventType: 'MESSAGE',
      extendedRequestId: 'ext-1',
      requestTime: '18/Dec/2026:10:00:00 +0000',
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

function makeSplitDdb(stateDb: ReturnType<typeof createInMemoryDdb>, lbDb: ReturnType<typeof createInMemoryDdb>) {
  return {
    send: vi.fn((cmd: unknown) => {
      const input = (cmd as { input?: { TableName?: string } }).input;
      if (input?.TableName === 'Leaderboard') return lbDb.ddb.send(cmd as never);
      return stateDb.ddb.send(cmd as never);
    }),
  } as unknown as DynamoDBDocumentClient;
}

function seedRunningRound(options?: { round?: number; status?: string; endsAt?: string; u1Score?: number; u2Score?: number }) {
  const round = options?.round ?? 1;
  const endsAt = options?.endsAt ?? new Date(BASE_MS + 65_000).toISOString();
  const startsAtMs = Date.parse(endsAt) - 60_000;
  const stateDb = createInMemoryDdb({
    initial: {
      'PARTY#p1|META': {
        PK: 'PARTY#p1',
        SK: 'META',
        partyId: 'p1',
        groupId: 'g1',
        status: options?.status ?? 'RUNNING',
        round,
        startsAt: new Date(startsAtMs).toISOString(),
        endsAt,
        startsAtEpochMs: startsAtMs,
        endsAtEpochMs: Date.parse(endsAt),
        lastBroadcastAtMs: 0,
        finalizeAttempts: 0,
        expiresAt: FUTURE_TTL,
      },
      'PARTY#p1|PLAYER#u-1': {
        PK: 'PARTY#p1',
        SK: 'PLAYER#u-1',
        partyId: 'p1',
        groupId: 'g1',
        userId: 'u-1',
        tokenHash: 'h1',
        connectionId: 'c-1',
        connectionStatus: 'CONNECTED',
        score: options?.u1Score ?? 40,
        lastSeq: 5,
        expiresAt: FUTURE_TTL,
      },
      'PARTY#p1|PLAYER#u-2': {
        PK: 'PARTY#p1',
        SK: 'PLAYER#u-2',
        partyId: 'p1',
        groupId: 'g1',
        userId: 'u-2',
        tokenHash: 'h2',
        connectionId: 'c-2',
        connectionStatus: 'CONNECTED',
        score: options?.u2Score ?? 25,
        lastSeq: 4,
        expiresAt: FUTURE_TTL,
      },
      'CONN#c-1|META': { PK: 'CONN#c-1', SK: 'META', connectionId: 'c-1', partyId: 'p1', groupId: 'g1', userId: 'u-1', expiresAt: FUTURE_TTL },
      'CONN#c-2|META': { PK: 'CONN#c-2', SK: 'META', connectionId: 'c-2', partyId: 'p1', groupId: 'g1', userId: 'u-2', expiresAt: FUTURE_TTL },
    },
  });
  const lbDb = createInMemoryDdb({ pkField: 'groupId', skField: 'userId' });
  const splitDdb = makeSplitDdb(stateDb, lbDb);
  return { stateDb, lbDb, splitDdb, round, endsAt };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('H-1: Stale-round timer execution protection', () => {
  it('returns SKIPPED_STALE_ROUND when Round 1 timer fires while Round 2 is RUNNING without mutating state, leaderboard, or sockets', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const round2EndsAt = new Date(BASE_MS + 130_000).toISOString();
    const round1EndsAt = new Date(BASE_MS + 65_000).toISOString();
    const { stateDb, lbDb, splitDdb } = seedRunningRound({ round: 2, endsAt: round2EndsAt, u1Score: 10, u2Score: 15 });

    const sent: unknown[] = [];
    const res = await finalizePartyRound(
      { gameSessionId: 'p1', partyId: 'p1', round: 1, endsAt: round1EndsAt },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({
          postToConnection: vi.fn(async (_cid: string, p: unknown) => {
            sent.push(p);
            return 'sent' as const;
          }),
        }),
        now: () => new Date(BASE_MS + 100_000),
      },
    );

    expect(res).toEqual({ status: 'SKIPPED_STALE_ROUND', partyId: 'p1', groupId: 'g1', round: 1 });
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'RUNNING', round: 2, endsAt: round2EndsAt });
    expect(lbDb.store.size).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('rejects missing or invalid round and endsAt inputs explicitly', async () => {
    const { splitDdb, endsAt } = seedRunningRound({ round: 1 });
    const baseDeps = { ddb: splitDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard' };

    await expect(finalizePartyRound({ partyId: 'p1', endsAt }, baseDeps)).rejects.toThrow(/positive integer/);
    await expect(finalizePartyRound({ partyId: 'p1', round: 0, endsAt }, baseDeps)).rejects.toThrow(/positive integer/);
    await expect(finalizePartyRound({ partyId: 'p1', round: 1.5, endsAt }, baseDeps)).rejects.toThrow(/positive integer/);
    await expect(finalizePartyRound({ partyId: 'p1', round: '1', endsAt }, baseDeps)).rejects.toThrow(/positive integer/);
    await expect(finalizePartyRound({ partyId: 'p1', round: 1 }, baseDeps)).rejects.toThrow(/valid ISO timestamp/);
    await expect(finalizePartyRound({ partyId: 'p1', round: 1, endsAt: 'not-a-date' }, baseDeps)).rejects.toThrow(
      /valid ISO timestamp/,
    );
  });

  it('rejects old endsAt even when round number matches, leaving state and leaderboard untouched', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { stateDb, lbDb, splitDdb, endsAt } = seedRunningRound({ round: 2 });
    const staleEndsAt = new Date(Date.parse(endsAt) - 5000).toISOString();
    const postSpy = vi.fn();

    const res = await finalizePartyRound(
      { partyId: 'p1', round: 2, endsAt: staleEndsAt },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({ postToConnection: postSpy }),
      },
    );

    expect(res.status).toBe('SKIPPED_STALE_ROUND');
    expect(stateDb.store.get('PARTY#p1|META')?.status).toBe('RUNNING');
    expect(lbDb.store.size).toBe(0);
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('rejects stale round mid-flight if META advances between initial read and RUNNING -> FINALIZING conditional update', async () => {
    const round1EndsAt = new Date(BASE_MS + 65_000).toISOString();
    const round2EndsAt = new Date(BASE_MS + 135_000).toISOString();
    const { stateDb, lbDb, splitDdb } = seedRunningRound({ round: 1, endsAt: round1EndsAt });

    let injectedRace = false;
    const racingDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof UpdateCommand && !injectedRace) {
          injectedRace = true;
          // Simulate Round 2 starting concurrently before Round 1's RUNNING -> FINALIZING commit.
          stateDb.store.set('PARTY#p1|META', {
            ...stateDb.store.get('PARTY#p1|META')!,
            round: 2,
            status: 'RUNNING',
            endsAt: round2EndsAt,
          });
        }
        return splitDdb.send(cmd as never);
      }),
    } as unknown as DynamoDBDocumentClient;

    const postSpy = vi.fn();
    const res = await finalizePartyRound(
      { partyId: 'p1', round: 1, endsAt: round1EndsAt },
      {
        ddb: racingDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({ postToConnection: postSpy }),
      },
    );

    expect(res.status).toBe('SKIPPED_STALE_ROUND');
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ round: 2, status: 'RUNNING', endsAt: round2EndsAt });
    expect(lbDb.store.size).toBe(0);
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('rejects stale round if META advances before FINALIZING -> COMPLETED conditional update', async () => {
    const round1EndsAt = new Date(BASE_MS + 65_000).toISOString();
    const round2EndsAt = new Date(BASE_MS + 135_000).toISOString();
    const { stateDb, splitDdb } = seedRunningRound({ round: 1, endsAt: round1EndsAt });

    let updateCount = 0;
    const racingDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof UpdateCommand) {
          const expr = cmd.input.UpdateExpression ?? '';
          if (expr.includes(':completed')) {
            updateCount++;
            if (updateCount === 1) {
              stateDb.store.set('PARTY#p1|META', {
                ...stateDb.store.get('PARTY#p1|META')!,
                round: 2,
                status: 'RUNNING',
                endsAt: round2EndsAt,
              });
            }
          }
        }
        return splitDdb.send(cmd as never);
      }),
    } as unknown as DynamoDBDocumentClient;

    const postSpy = vi.fn();
    const res = await finalizePartyRound(
      { partyId: 'p1', round: 1, endsAt: round1EndsAt },
      {
        ddb: racingDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({ postToConnection: postSpy }),
      },
    );

    expect(res.status).toBe('SKIPPED_STALE_ROUND');
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ round: 2, status: 'RUNNING' });
    expect(postSpy).not.toHaveBeenCalled();
  });
});

describe('M-1: FINALIZING recovery & Step Functions failure handling', () => {
  it('resumes cleanly from FINALIZING after partial leaderboard writes without duplicating awards', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { stateDb, lbDb, splitDdb, round, endsAt } = seedRunningRound({ round: 1, u1Score: 55, u2Score: 30 });

    // Simulate failure after transition to FINALIZING and 1st Leaderboard PutCommand.
    let putCount = 0;
    const failingDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof PutCommand) {
          putCount++;
          if (putCount === 2) {
            const err = new Error('ProvisionedThroughputExceededException');
            err.name = 'ProvisionedThroughputExceededException';
            throw err;
          }
        }
        return splitDdb.send(cmd as never);
      }),
    } as unknown as DynamoDBDocumentClient;

    await expect(
      finalizePartyRound(
        { partyId: 'p1', round, endsAt },
        {
          ddb: failingDdb,
          stateTableName: 'PartyState',
          leaderboardTableName: 'Leaderboard',
          wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
          createSender: () => ({ postToConnection: vi.fn(async () => 'sent' as const) }),
          now: () => new Date(BASE_MS + 65_100),
        },
      ),
    ).rejects.toThrow(/ProvisionedThroughputExceededException/);

    // Verify partial failure left META in FINALIZING with attempt recorded and 1/2 leaderboard entries written.
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'FINALIZING', round: 1, finalizeAttempts: 1 });
    expect(lbDb.store.size).toBe(1);

    // Retry resumes FINALIZING cleanly, writes remaining leaderboard entries, marks COMPLETED, and broadcasts results once.
    const resultsFrames: unknown[] = [];
    const retryRes = await finalizePartyRound(
      { partyId: 'p1', round, endsAt },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({
          postToConnection: vi.fn(async (_cid: string, p: unknown) => {
            resultsFrames.push(p);
            return 'sent' as const;
          }),
        }),
        now: () => new Date(BASE_MS + 67_000),
      },
    );

    expect(retryRes).toMatchObject({ status: 'COMPLETED', round: 1, winner: 'u-1', broadcastRetried: false });
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({
      status: 'COMPLETED',
      winnerId: 'u-1',
      finalizeAttempts: 2,
    });
    expect(stateDb.store.get('PARTY#p1|META')?.resultsBroadcastAt).toBeDefined();
    expect(lbDb.store.size).toBe(2);
    expect(lbDb.store.get('g1|u-1')).toMatchObject({ score: 55, badges: ['fast-unwrapper', 'participant'] });
    expect(lbDb.store.get('g1|u-2')).toMatchObject({ score: 30, badges: ['participant'] });
    expect(resultsFrames).toHaveLength(2);

    // Duplicate recovery invocation is safely idempotent without re-writing or re-broadcasting.
    const lbPutSpy = (lbDb.ddb.send as unknown as ReturnType<typeof vi.fn>).mockClear();
    const dupRes = await finalizePartyRound(
      { partyId: 'p1', round, endsAt },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({ postToConnection: vi.fn() }),
      },
    );
    expect(dupRes).toMatchObject({ status: 'ALREADY_COMPLETED', round: 1, winner: 'u-1', broadcastRetried: false });
    expect(lbPutSpy).not.toHaveBeenCalled();
  });

  it('recordFinalizeFailure preserves FINALIZING with diagnostic metadata and notifies clients when retries exhaust', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { stateDb, splitDdb, round, endsAt } = seedRunningRound({ round: 1, status: 'FINALIZING' });
    const errorsSent: unknown[] = [];

    const out = await recordFinalizeFailure(
      {
        action: 'recordFailure',
        partyId: 'p1',
        round,
        endsAt,
        errorInfo: { Error: 'DynamoTransientError', Cause: 'Timed out after 3 retries' },
      },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({
          postToConnection: vi.fn(async (_cid: string, p: unknown) => {
            errorsSent.push(p);
            return 'sent' as const;
          }),
        }),
        now: () => new Date(BASE_MS + 80_000),
      },
    );

    expect(out).toEqual({ status: 'FAILURE_RECORDED', partyId: 'p1', groupId: 'g1', round: 1 });
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({
      status: 'FINALIZING',
      finalizeFailedAt: new Date(BASE_MS + 80_000).toISOString(),
    });
    expect(stateDb.store.get('PARTY#p1|META')?.finalizeError).toContain('DynamoTransientError');
    expect(errorsSent[0]).toMatchObject({ type: 'error', code: 'FINALIZATION_RETRYABLE' });

    // Recovery after Catch succeeds and clears finalizeError/finalizeFailedAt.
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const recovered = await finalizePartyRound(
      { partyId: 'p1', round, endsAt },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({ postToConnection: vi.fn(async () => 'sent' as const) }),
        now: () => new Date(BASE_MS + 90_000),
      },
    );
    expect(recovered.status).toBe('COMPLETED');
    expect(stateDb.store.get('PARTY#p1|META')?.finalizeError).toBeUndefined();
    expect(stateDb.store.get('PARTY#p1|META')?.finalizeFailedAt).toBeUndefined();
  });

  it('rejects recovery and failure-recording calls targeting a stale round while Round 2 is active', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r2Ends = new Date(BASE_MS + 130_000).toISOString();
    const r1Ends = new Date(BASE_MS + 65_000).toISOString();
    const { stateDb, splitDdb } = seedRunningRound({ round: 2, status: 'RUNNING', endsAt: r2Ends });

    expect(
      await finalizePartyRound(
        { partyId: 'p1', round: 1, endsAt: r1Ends },
        { ddb: splitDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard' },
      ),
    ).toMatchObject({ status: 'SKIPPED_STALE_ROUND', round: 1 });

    expect(
      await recordFinalizeFailure(
        { action: 'recordFailure', partyId: 'p1', round: 1, endsAt: r1Ends, errorInfo: { Error: 'OldErr' } },
        { ddb: splitDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard' },
      ),
    ).toMatchObject({ status: 'SKIPPED_STALE_ROUND', round: 1 });

    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'RUNNING', round: 2 });
    expect(stateDb.store.get('PARTY#p1|META')?.finalizeError).toBeUndefined();
  });
});

describe('M-2: Results broadcast retry & sync recovery', () => {
  it('retries failed/partial WebSocket broadcasts without rewriting leaderboard and allows sync recovery after completion', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { stateDb, lbDb, splitDdb, round, endsAt } = seedRunningRound({ round: 1, u1Score: 80, u2Score: 45 });

    // Attempt 1: c-1 succeeds, c-2 fails (network blip), so BroadcastIncompleteError triggers Step Functions retry.
    await expect(
      finalizePartyRound(
        { partyId: 'p1', round, endsAt },
        {
          ddb: splitDdb,
          stateTableName: 'PartyState',
          leaderboardTableName: 'Leaderboard',
          wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
          createSender: () => ({
            postToConnection: vi.fn(async (cid: string) => {
              if (cid === 'c-2') throw new Error('ManagementApiTimeout');
              return 'sent' as const;
            }),
          }),
          now: () => new Date(BASE_MS + 65_100),
        },
      ),
    ).rejects.toBeInstanceOf(BroadcastIncompleteError);

    // Phase 1 committed COMPLETED & Leaderboard, while resultsBroadcastAt stayed unset so retry only replays broadcast.
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'COMPLETED', winnerId: 'u-1' });
    expect(stateDb.store.get('PARTY#p1|META')?.resultsBroadcastAt).toBeUndefined();
    expect(lbDb.store.size).toBe(2);

    // Player c-2 reconnects via sync BEFORE retry runs and immediately gets final results from COMPLETED state.
    const syncFrames: unknown[] = [];
    await handleSync(wsEvent('c-2', JSON.stringify({ action: 'sync' })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender: () => ({
        postToConnection: vi.fn(async (_cid: string, p: unknown) => {
          syncFrames.push(p);
          return 'sent' as const;
        }),
      }),
      now: () => new Date(BASE_MS + 66_000),
    });
    expect(syncFrames.map((f) => (f as { type: string }).type)).toEqual(['lobby', 'results']);
    expect(syncFrames[1]).toMatchObject({ type: 'results', round: 1, winner: 'u-1' });

    // Attempt 2: c-1 is now GoneException (cleaned up) and c-2 receives results -> records resultsBroadcastAt with ZERO Leaderboard writes!
    const lbWriteSpy = (lbDb.ddb.send as unknown as ReturnType<typeof vi.fn>).mockClear();
    const delivered: string[] = [];
    const retryOut = await finalizePartyRound(
      { partyId: 'p1', round, endsAt },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({
          postToConnection: vi.fn(async (cid: string) => {
            if (cid === 'c-1') return 'gone' as const;
            delivered.push(cid);
            return 'sent' as const;
          }),
        }),
        now: () => new Date(BASE_MS + 68_000),
      },
    );

    expect(retryOut).toMatchObject({
      status: 'COMPLETED',
      round: 1,
      winner: 'u-1',
      broadcastRetried: true,
      broadcastSummary: { total: 2, sent: 1, gone: 1, failed: 0 },
    });
    expect(lbWriteSpy).not.toHaveBeenCalled();
    expect(delivered).toEqual(['c-2']);
    expect(stateDb.store.has('CONN#c-1|META')).toBe(false);
    expect(stateDb.store.get('PARTY#p1|META')?.resultsBroadcastAt).toBe(new Date(BASE_MS + 68_000).toISOString());

    // Attempt 3: already delivered -> returns ALREADY_COMPLETED and does NOT re-broadcast!
    const rebroadcastSpy = vi.fn();
    const afterOut = await finalizePartyRound(
      { partyId: 'p1', round, endsAt },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({ postToConnection: rebroadcastSpy }),
      },
    );
    expect(afterOut).toMatchObject({ status: 'ALREADY_COMPLETED', round: 1, broadcastRetried: false });
    expect(rebroadcastSpy).not.toHaveBeenCalled();
  });

  it('never broadcasts old round results when a stale Round 1 timer retries against COMPLETED Round 2', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r2Ends = new Date(BASE_MS + 130_000).toISOString();
    const r1Ends = new Date(BASE_MS + 65_000).toISOString();
    const { splitDdb } = seedRunningRound({ round: 2, status: 'COMPLETED', endsAt: r2Ends });
    const postSpy = vi.fn();

    const res = await finalizePartyRound(
      { partyId: 'p1', round: 1, endsAt: r1Ends },
      {
        ddb: splitDdb,
        stateTableName: 'PartyState',
        leaderboardTableName: 'Leaderboard',
        wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
        createSender: () => ({ postToConnection: postSpy }),
      },
    );

    expect(res.status).toBe('SKIPPED_STALE_ROUND');
    expect(postSpy).not.toHaveBeenCalled();
  });
});

describe('D. Tap concurrency, ordering, and elapsed-time cap integrity', () => {
  it('handles reordered sequences, concurrent lastTapAtMs optimistic retry, and TAP_CONFLICT without double-incrementing', async () => {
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
          lastSeq: 0,
          lastTapAtMs: startsAtMs + 1000,
          expiresAt: FUTURE_TTL,
        },
        'CONN#c-1|META': { PK: 'CONN#c-1', SK: 'META', connectionId: 'c-1', partyId: 'p1', groupId: 'g1', userId: 'u-1', expiresAt: FUTURE_TTL },
      },
    });

    const frames: unknown[] = [];
    const createSender = () => ({
      postToConnection: vi.fn(async (_cid: string, p: unknown) => {
        frames.push(p);
        return 'sent' as const;
      }),
    });

    // Reordered arrival: seq=3 arrives first -> sets score=6, lastSeq=3; delayed seq=2 is rejected as DUPLICATE_SEQ.
    await expect(
      handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 6, seq: 3 })), {
        ddb,
        tableName: 'PartyState',
        createSender,
        now: () => new Date(startsAtMs + 1300),
      }),
    ).resolves.toEqual({ statusCode: 200 });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(6);

    const lateReordered = await handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 5, seq: 2 })), {
      ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(startsAtMs + 1310),
    });
    expect(lateReordered).toMatchObject({ statusCode: 409 });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'DUPLICATE_SEQ' });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(6);

    // Concurrent lastTapAtMs optimistic contention: attempt 0 sees stale lastTapAtMs, attempt 1 reads updated lastTapAtMs (at +1500ms -> +100ms elapsed -> floor(2.4)=2 -> adds 2).
    const origSend = ddb.send as unknown as (cmd: unknown) => Promise<unknown>;
    let injectedFirstUpdateRace = false;
    const retryRaceDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof UpdateCommand && (cmd.input.Key as Record<string, string>)?.SK === 'PLAYER#u-1' && !injectedFirstUpdateRace) {
          injectedFirstUpdateRace = true;
          // Another tap seq=4 landed concurrently at +1400ms (+2 score).
          store.set('PARTY#p1|PLAYER#u-1', {
            ...store.get('PARTY#p1|PLAYER#u-1')!,
            lastSeq: 4,
            lastTapAtMs: startsAtMs + 1400,
            tapTokens: 0,
            score: 8,
          });
        }
        return origSend(cmd);
      }),
    } as unknown as DynamoDBDocumentClient;

    const recoveredTap = await handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 5, seq: 5 })), {
      ddb: retryRaceDdb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(startsAtMs + 1500),
    });
    expect(recoveredTap).toEqual({ statusCode: 200 });
    // Elapsed from updated +1400ms to +1500ms = 100ms -> floor(0.1 * 24) = 2 (capped, NOT 5!).
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(10);
    expect(store.get('PARTY#p1|PLAYER#u-1')?.lastSeq).toBe(5);

    // Double persistent optimistic contention hits 409 TAP_CONFLICT after 2 attempts without incrementing score.
    let conflictCount = 0;
    const doubleConflictDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof UpdateCommand && (cmd.input.Key as Record<string, string>)?.SK === 'PLAYER#u-1') {
          conflictCount++;
          const current = store.get('PARTY#p1|PLAYER#u-1')!;
          store.set('PARTY#p1|PLAYER#u-1', {
            ...current,
            lastTapAtMs: (current.lastTapAtMs as number) + 1,
          });
        }
        return origSend(cmd);
      }),
    } as unknown as DynamoDBDocumentClient;

    const conflictRes = await handleTap(wsEvent('c-1', JSON.stringify({ action: 'tap', n: 4, seq: 6 })), {
      ddb: doubleConflictDdb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(startsAtMs + 1800),
    });
    expect(conflictCount).toBe(2);
    expect(conflictRes).toMatchObject({ statusCode: 409 });
    expect(frames.at(-1)).toMatchObject({ type: 'error', code: 'TAP_CONFLICT' });
    expect(store.get('PARTY#p1|PLAYER#u-1')?.score).toBe(10);
  });
});

describe('E. Start concurrency & ambiguous StartExecution timeout safety', () => {
  it('ensures simultaneous start requests produce only one RUNNING round transition and one Step Functions timer', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { stateDb } = seedRunningRound({ status: 'LOBBY', round: 0 });
    const meta = stateDb.store.get('PARTY#p1|META')!;
    delete meta.startsAt;
    delete meta.endsAt;
    delete meta.startsAtEpochMs;
    delete meta.endsAtEpochMs;

    const origSend = stateDb.ddb.send as unknown as (cmd: unknown) => Promise<unknown>;
    let metaReads = 0;
    let releaseReads!: () => void;
    const bothReadMeta = new Promise<void>((r) => {
      releaseReads = r;
    });
    const gatedDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof GetCommand && (cmd.input.Key as Record<string, string>)?.SK === 'META') {
          const res = await origSend(cmd);
          metaReads++;
          if (metaReads === 2) releaseReads();
          await bothReadMeta;
          return res;
        }
        return origSend(cmd);
      }),
    } as unknown as DynamoDBDocumentClient;

    const startTimer = vi.fn().mockResolvedValue('arn:aws:states:ap-south-1:123456789012:execution:t:1');
    const createSender = () => ({ postToConnection: vi.fn(async () => 'sent' as const) });

    const [r1, r2] = await Promise.all([
      handleStart(wsEvent('c-1', JSON.stringify({ action: 'start' })), {
        ddb: gatedDdb,
        tableName: 'PartyState',
        createSender,
        startTimer,
        now: () => new Date(BASE_MS),
      }),
      handleStart(wsEvent('c-2', JSON.stringify({ action: 'start' })), {
        ddb: gatedDdb,
        tableName: 'PartyState',
        createSender,
        startTimer,
        now: () => new Date(BASE_MS + 100),
      }),
    ]);

    expect([(r1 as { statusCode: number }).statusCode, (r2 as { statusCode: number }).statusCode].sort()).toEqual([200, 409]);
    expect(startTimer).toHaveBeenCalledTimes(1);
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'RUNNING', round: 1 });
  });

  it('handles ExecutionAlreadyExists idempotently and protects Round 2 against orphaned timer after ambiguous StartExecution timeout', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});

    const { stateDb, lbDb, splitDdb } = seedRunningRound({ status: 'LOBBY', round: 0 });
    const createSender = () => ({ postToConnection: vi.fn(async () => 'sent' as const) });

    // 1. Ambiguous StartExecution timeout: AWS created the execution (captured in orphanedTimer) before throwing timeout.
    let orphanedTimerInput: { gameSessionId: string; round: number; endsAt: string } | undefined;
    const timeoutStart = await handleStart(wsEvent('c-1', JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(BASE_MS),
      startTimer: async (input) => {
        orphanedTimerInput = { gameSessionId: input.gameSessionId, round: input.round, endsAt: input.endsAt };
        const err = new Error('TimeoutError');
        err.name = 'TimeoutError';
        throw err;
      },
    });
    expect(timeoutStart).toMatchObject({ statusCode: 502 });
    // Rolled back to LOBBY while keeping round: 1 so next start uses round: 2!
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'LOBBY', round: 1 });
    expect(stateDb.store.get('PARTY#p1|META')?.endsAt).toBeUndefined();

    // 2. Player presses start again -> starts Round 2 cleanly.
    let round2TimerInput: { gameSessionId: string; round: number; endsAt: string } | undefined;
    const retryStart = await handleStart(wsEvent('c-1', JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(BASE_MS + 10_000),
      startTimer: async (input) => {
        round2TimerInput = { gameSessionId: input.gameSessionId, round: input.round, endsAt: input.endsAt };
        return 'arn:aws:states:ap-south-1:123456789012:execution:t:r2';
      },
    });
    expect(retryStart).toEqual({ statusCode: 200 });
    expect(round2TimerInput?.round).toBe(2);

    // 3. Duplicate StartExecution (ExecutionAlreadyExists) does NOT roll back RUNNING state.
    const metaCompleted = { ...stateDb.store.get('PARTY#p1|META')!, status: 'COMPLETED' };
    stateDb.store.set('PARTY#p1|META', metaCompleted);
    const execExistsErr = new Error('ExecutionAlreadyExists');
    execExistsErr.name = 'ExecutionAlreadyExists';
    const replayIdempotent = await handleStart(wsEvent('c-2', JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: 'PartyState',
      createSender,
      now: () => new Date(BASE_MS + 20_000),
      startTimer: async () => {
        throw execExistsErr;
      },
    });
    expect(replayIdempotent).toEqual({ statusCode: 200 });
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'RUNNING', round: 3 });

    // 4. When the orphaned Round 1 timer from step 1 fires later, it returns SKIPPED_STALE_ROUND cleanly.
    const staleResult = await finalizePartyRound(orphanedTimerInput!, {
      ddb: splitDdb,
      stateTableName: 'PartyState',
      leaderboardTableName: 'Leaderboard',
      wsCallbackUrl: 'https://ws123.execute-api.ap-south-1.amazonaws.com/prod',
      createSender,
    });
    expect(staleResult).toMatchObject({ status: 'SKIPPED_STALE_ROUND', round: 1 });
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'RUNNING', round: 3 });
    expect(lbDb.store.size).toBe(0);
  });

  it('prevents concurrent replay starts from COMPLETED so player scores reset atomically once', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { stateDb } = seedRunningRound({ status: 'COMPLETED', round: 1, u1Score: 99, u2Score: 42 });

    const origSend = stateDb.ddb.send as unknown as (cmd: unknown) => Promise<unknown>;
    let metaReads = 0;
    let releaseReads!: () => void;
    const bothReadMeta = new Promise<void>((r) => {
      releaseReads = r;
    });
    const gatedDdb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof GetCommand && (cmd.input.Key as Record<string, string>)?.SK === 'META') {
          const res = await origSend(cmd);
          metaReads++;
          if (metaReads === 2) releaseReads();
          await bothReadMeta;
          return res;
        }
        return origSend(cmd);
      }),
    } as unknown as DynamoDBDocumentClient;

    const startTimer = vi.fn().mockResolvedValue('arn:aws:states:ap-south-1:123456789012:execution:t:replay2');
    const createSender = () => ({ postToConnection: vi.fn(async () => 'sent' as const) });

    const [r1, r2] = await Promise.all([
      handleStart(wsEvent('c-1', JSON.stringify({ action: 'start' })), {
        ddb: gatedDdb,
        tableName: 'PartyState',
        createSender,
        startTimer,
        now: () => new Date(BASE_MS + 100_000),
      }),
      handleStart(wsEvent('c-2', JSON.stringify({ action: 'start' })), {
        ddb: gatedDdb,
        tableName: 'PartyState',
        createSender,
        startTimer,
        now: () => new Date(BASE_MS + 100_100),
      }),
    ]);

    expect([(r1 as { statusCode: number }).statusCode, (r2 as { statusCode: number }).statusCode].sort()).toEqual([200, 409]);
    expect(startTimer).toHaveBeenCalledTimes(1);
    expect(stateDb.store.get('PARTY#p1|META')).toMatchObject({ status: 'RUNNING', round: 2 });
    expect(stateDb.store.get('PARTY#p1|PLAYER#u-1')).toMatchObject({ score: 0 });
    expect(stateDb.store.get('PARTY#p1|PLAYER#u-1')?.lastSeq).toBeUndefined();
  });
});

describe('F. Mock fidelity & Lambda handler dispatch', () => {
  it('in-memory DynamoDB mock validates ExpressionAttributeNames and evaluates parenthesized OR/AND conditions strictly', async () => {
    const { ddb } = createInMemoryDdb({
      initial: {
        'PARTY#p1|META': { PK: 'PARTY#p1', SK: 'META', status: 'COMPLETED', round: 1 },
      },
    });

    await expect(
      ddb.send(
        new UpdateCommand({
          TableName: 'PartyState',
          Key: { PK: 'PARTY#p1', SK: 'META' },
          UpdateExpression: 'SET #status = :running',
          ConditionExpression: 'attribute_exists(PK) AND (#status = :lobby OR #status = :completed)',
          // Intentionally omit ExpressionAttributeNames['#status'] to confirm strict validation.
          ExpressionAttributeValues: { ':running': 'RUNNING', ':lobby': 'LOBBY', ':completed': 'COMPLETED' },
        }),
      ),
    ).rejects.toThrow(/Missing ExpressionAttributeNames entry/);
  });

  it('recordFinalizeFailure never clobbers a COMPLETED round when only broadcast retries exhaust, and handler validates env', async () => {
    const { stateDb, splitDdb, round, endsAt } = seedRunningRound({ round: 1, status: 'COMPLETED' });
    const out = await recordFinalizeFailure(
      { action: 'recordFailure', partyId: 'p1', round, endsAt, errorInfo: { Error: 'BroadcastIncompleteError' } },
      { ddb: splitDdb, stateTableName: 'PartyState', leaderboardTableName: 'Leaderboard' },
    );
    expect(out).toMatchObject({ status: 'ALREADY_COMPLETED', round: 1 });
    expect(stateDb.store.get('PARTY#p1|META')?.status).toBe('COMPLETED');
    expect(stateDb.store.get('PARTY#p1|META')?.finalizeFailedAt).toBeUndefined();

    const prevTable = process.env.PARTY_STATE_TABLE;
    delete process.env.PARTY_STATE_TABLE;
    try {
      await expect(finalizeHandler({ partyId: 'p1', round: 1, endsAt })).rejects.toThrow(/PARTY_STATE_TABLE/);
    } finally {
      if (prevTable !== undefined) process.env.PARTY_STATE_TABLE = prevTable;
    }
  });
});
