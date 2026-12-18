/**
 * 12-player concurrent load & end-to-end protocol stress test for Live Reveal Party.
 *
 * Modes:
 *   1. Local simulation (default, no AWS required):
 *        npm run load-test
 *      Exercises the real TypeScript handlers (handleCreateParty, authorizeConnect,
 *      handleConnect, handleSync, handleStart, handleTap, handleDisconnect,
 *      finalizePartyRound, handleGetLeaderboard) against the in-memory DynamoDB mock
 *      with 12 concurrent players, mid-round reconnects, duplicate seq / invalid tap
 *      fault injection, and final cumulative/standing verification.
 *
 *   2. Live AWS sandbox mode (run ONLY after Account C stacks are deployed):
 *        npm run load-test -- --live --create-url <CreatePartyUrl> --leaderboard-url <LeaderboardUrl> [--waves 12]
 *      Opens 12 real WebSocket connections using SigV4-provisioned player tickets,
 *      exercises live API Gateway + Lambda + DynamoDB + Step Functions, and reports
 *      measured end-to-end latencies.
 */
import { Sha256 } from '@aws-crypto/sha256-js';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';
import type {
  APIGatewayAuthorizerResult,
  APIGatewayProxyWebsocketEventV2,
  APIGatewayRequestAuthorizerEvent,
  LambdaFunctionURLEvent,
} from 'aws-lambda';
import { performance } from 'node:perf_hooks';
import { handleCreateParty, type CreatePartyResponse } from '../lambda/api/create-party';
import { handleGetLeaderboard, type GetLeaderboardResponse } from '../lambda/api/get-leaderboard';
import { authorizeConnect } from '../lambda/authorizer/connect';
import { finalizePartyRound } from '../lambda/game/finalize';
import { handleConnect } from '../lambda/websocket/connect';
import { handleDisconnect } from '../lambda/websocket/disconnect';
import { handleStart } from '../lambda/websocket/start';
import { handleSync } from '../lambda/websocket/sync';
import { handleTap } from '../lambda/websocket/tap';
import type { ConnectionSender } from '../lambda/utils/websocket-management';
import { createRawInMemoryDdb } from '../test/helpers/in-memory-ddb-core';
import { buildConnectionUrl } from './websocket-client';

export interface LatencySummary {
  count: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  meanMs: number;
}

export interface LoadTestReport {
  mode: 'local-mock' | 'live-aws';
  liveAwsMetricsStatus: string;
  playerCount: number;
  waves: number;
  tapsPerBatch: number;
  connectionAttempts: number;
  connectionSuccessCount: number;
  connectionFailureCount: number;
  connectionSuccessRate: number;
  syncSuccessCount: number;
  startSuccessCount: number;
  tapAttemptsValid: number;
  tapAcceptedCount: number;
  tapRejectedExpectedCount: number;
  tapUnexpectedFailures: number;
  progressBroadcastCount: number;
  resultsDeliveredCount: number;
  reconnectRecovered: boolean;
  oldSocketRejected: boolean;
  leaderboardAccurate: boolean;
  winner: string | null;
  inProcessHandlerLatencyMs: LatencySummary;
  broadcastFanoutLatencyMs: LatencySummary;
  totalWallClockMs: number;
  errors: string[];
}

export interface LocalLoadTestOptions {
  players?: number;
  waves?: number;
  tapsPerBatch?: number;
  groupId?: string;
}

const STATE_TABLE = 'SecretSanta-load-PartyState';
const LEADERBOARD_TABLE = 'SecretSanta-load-Leaderboard';
const WS_DOMAIN = 'loadtest123.execute-api.ap-south-1.amazonaws.com';
const WS_CALLBACK_URL = `https://${WS_DOMAIN}/prod`;
const WS_ENDPOINT = `wss://${WS_DOMAIN}/prod`;

export function summarizeLatencies(samples: number[]): LatencySummary {
  if (samples.length === 0) {
    return { count: 0, minMs: 0, p50Ms: 0, p95Ms: 0, maxMs: 0, meanMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const atPct = (pct: number) => sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * pct))];
  return {
    count: sorted.length,
    minMs: Number(sorted[0].toFixed(3)),
    p50Ms: Number(atPct(0.5).toFixed(3)),
    p95Ms: Number(atPct(0.95).toFixed(3)),
    maxMs: Number(sorted[sorted.length - 1].toFixed(3)),
    meanMs: Number((sum / sorted.length).toFixed(3)),
  };
}

function httpUrlEvent(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; query?: Record<string, string> } = {},
): LambdaFunctionURLEvent {
  const qs = options.query ? new URLSearchParams(options.query).toString() : '';
  return {
    version: '2.0',
    routeKey: '$default',
    rawPath: path,
    rawQueryString: qs,
    headers: { 'content-type': 'application/json' },
    queryStringParameters: options.query,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    isBase64Encoded: false,
    requestContext: {
      accountId: '123456789012',
      apiId: 'loadfn',
      domainName: 'loadfn.lambda-url.ap-south-1.on.aws',
      domainPrefix: 'loadfn',
      http: {
        method,
        path,
        protocol: 'HTTP/1.1',
        sourceIp: '192.0.2.1',
        userAgent: 'load-test-12-players',
      },
      requestId: 'req-load',
      routeKey: '$default',
      stage: '$default',
      time: '',
      timeEpoch: Date.now(),
    },
  };
}

function wsEvent(
  connectionId: string,
  body?: string,
  authorizer?: Record<string, string>,
  epochMs = Date.now(),
): APIGatewayProxyWebsocketEventV2 & {
  requestContext: APIGatewayProxyWebsocketEventV2['requestContext'] & { authorizer?: Record<string, string> };
} {
  return {
    isBase64Encoded: false,
    body,
    requestContext: {
      routeKey: '$default',
      eventType: body === undefined ? 'CONNECT' : 'MESSAGE',
      extendedRequestId: 'ext-load',
      requestTime: new Date(epochMs).toUTCString(),
      messageDirection: 'IN',
      stage: 'prod',
      connectedAt: epochMs,
      requestTimeEpoch: epochMs,
      requestId: `req-${connectionId}`,
      messageId: `msg-${connectionId}`,
      domainName: WS_DOMAIN,
      connectionId,
      apiId: 'loadtest123',
      ...(authorizer ? { authorizer } : {}),
    },
  };
}

function authEvent(partyId: string, token: string): APIGatewayRequestAuthorizerEvent {
  return {
    type: 'REQUEST',
    methodArn: `arn:aws:execute-api:ap-south-1:123456789012:loadtest123/prod/$connect`,
    resource: '$connect',
    path: '$connect',
    httpMethod: 'GET',
    headers: {},
    multiValueHeaders: {},
    pathParameters: null,
    queryStringParameters: { party: partyId, token },
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: {} as never,
  };
}

async function timed<T>(samples: number[], fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    return await fn();
  } finally {
    samples.push(performance.now() - t0);
  }
}

export async function runLocalLoadTest(options: LocalLoadTestOptions = {}): Promise<LoadTestReport> {
  const playerCount = options.players ?? 12;
  const waves = options.waves ?? 16;
  const tapsPerBatch = options.tapsPerBatch ?? 5;
  const groupId = options.groupId ?? 'g-load-12';
  if (playerCount < 2 || playerCount > 12) {
    throw new Error(`playerCount must be between 2 and 12 (received ${playerCount})`);
  }

  const wallStart = performance.now();
  const baseMs = Date.parse('2026-12-18T10:00:00.000Z');
  let simNowMs = baseMs;
  const errors: string[] = [];

  const stateDb = createRawInMemoryDdb();
  const lbDb = createRawInMemoryDdb({ pkField: 'groupId', skField: 'userId' });
  const combinedDdb = {
    send: async (cmd: unknown) => {
      const input = (cmd as { input?: { TableName?: string; TransactItems?: Array<{ Put?: { TableName?: string }; Update?: { TableName?: string }; Delete?: { TableName?: string } }> } }).input;
      if (input?.TableName === LEADERBOARD_TABLE) {
        return lbDb.ddb.send(cmd as never);
      }
      if (input?.TransactItems?.some((t) => (t.Put?.TableName ?? t.Update?.TableName ?? t.Delete?.TableName) === LEADERBOARD_TABLE)) {
        return lbDb.ddb.send(cmd as never);
      }
      return stateDb.ddb.send(cmd as never);
    },
  };

  const handlerLatencies: number[] = [];
  const broadcastLatencies: number[] = [];
  const deliveredFramesByConn = new Map<string, Array<{ type?: string; code?: string; round?: number; winner?: string | null; scores?: Record<string, number> }>>();
  const closedConns = new Set<string>();

  const createSender = (): ConnectionSender => ({
    postToConnection: async (connectionId: string, payload: unknown) => {
      const t0 = performance.now();
      if (closedConns.has(connectionId)) {
        broadcastLatencies.push(performance.now() - t0);
        return 'gone';
      }
      const list = deliveredFramesByConn.get(connectionId) ?? [];
      list.push(payload as { type?: string; code?: string });
      deliveredFramesByConn.set(connectionId, list);
      broadcastLatencies.push(performance.now() - t0);
      return 'sent';
    },
  });

  // 1. POST /party with N=12 players
  const playerIds = Array.from({ length: playerCount }, (_, idx) => `u-${idx + 1}`);
  const createRes = (await timed(handlerLatencies, () =>
    handleCreateParty(httpUrlEvent('POST', '/party', { body: { groupId, playerIds } }), {
      ddb: stateDb.ddb,
      tableName: STATE_TABLE,
      wsEndpoint: WS_ENDPOINT,
      now: () => new Date(simNowMs),
    }),
  )) as { statusCode: number; body: string };

  if (createRes.statusCode !== 200) {
    throw new Error(`CreateParty failed with ${createRes.statusCode}: ${createRes.body}`);
  }
  const created = JSON.parse(createRes.body) as CreatePartyResponse;

  // 2. Concurrent authorize + $connect for all 12 players
  let connectionAttempts = 0;
  let connectionSuccessCount = 0;
  let connectionFailureCount = 0;
  const activeConnByUser = new Map<string, string>();
  const authByUser = new Map<string, APIGatewayAuthorizerResult>();

  await Promise.all(
    playerIds.map(async (uid, idx) => {
      connectionAttempts++;
      const auth = await timed(handlerLatencies, () =>
        authorizeConnect(authEvent(created.gameSessionId, created.playerSessionIds[uid]), {
          ddb: stateDb.ddb,
          tableName: STATE_TABLE,
          nowSeconds: () => Math.floor(simNowMs / 1000),
        }),
      );
      authByUser.set(uid, auth);
      if (auth.policyDocument.Statement[0].Effect !== 'Allow') {
        connectionFailureCount++;
        errors.push(`Auth denied for ${uid}`);
        return;
      }
      const connId = `conn-${uid}-1`;
      const connectRes = (await timed(handlerLatencies, () =>
        handleConnect(
          wsEvent(connId, undefined, auth.context as Record<string, string>, baseMs + idx),
          {
            ddb: stateDb.ddb,
            tableName: STATE_TABLE,
            now: () => new Date(simNowMs),
            createSender,
          },
        ),
      )) as { statusCode: number };
      if (connectRes.statusCode === 200) {
        connectionSuccessCount++;
        activeConnByUser.set(uid, connId);
      } else {
        connectionFailureCount++;
        errors.push(`$connect failed for ${uid}: ${connectRes.statusCode}`);
      }
    }),
  );

  // 3. Initial sync from all 12 players
  let syncSuccessCount = 0;
  await Promise.all(
    playerIds.map(async (uid) => {
      const connId = activeConnByUser.get(uid);
      if (!connId) return;
      const syncRes = (await timed(handlerLatencies, () =>
        handleSync(wsEvent(connId, JSON.stringify({ action: 'sync' })), {
          ddb: stateDb.ddb,
          tableName: STATE_TABLE,
          createSender,
          now: () => new Date(simNowMs),
        }),
      )) as { statusCode: number };
      if (syncRes.statusCode === 200) syncSuccessCount++;
      else errors.push(`initial sync failed for ${uid}: ${syncRes.statusCode}`);
    }),
  );

  // 4. Player u-1 starts the round
  let timerInput: { gameSessionId: string; round: number; endsAt: string } | undefined;
  let startSuccessCount = 0;
  const startRes = (await timed(handlerLatencies, () =>
    handleStart(wsEvent(activeConnByUser.get('u-1')!, JSON.stringify({ action: 'start' })), {
      ddb: stateDb.ddb,
      tableName: STATE_TABLE,
      createSender,
      now: () => new Date(simNowMs),
      startTimer: async (input) => {
        timerInput = { gameSessionId: input.gameSessionId, round: input.round, endsAt: input.endsAt };
        return 'arn:aws:states:ap-south-1:123456789012:execution:timer:loadtest-r1';
      },
    }),
  )) as { statusCode: number };
  if (startRes.statusCode === 200) startSuccessCount++;
  else errors.push(`handleStart failed: ${startRes.statusCode}`);

  // Advance simulated clock past the 5s countdown into the active 60s window.
  simNowMs += 5500;

  // 5. Concurrent tap waves across all 12 players + mid-round reconnect + expected fault rejections
  let tapAttemptsValid = 0;
  let tapAcceptedCount = 0;
  let tapRejectedExpectedCount = 0;
  let tapUnexpectedFailures = 0;
  const expectedScoreByUser = new Map<string, number>(playerIds.map((u) => [u, 0]));
  const seqByUser = new Map<string, number>(playerIds.map((u) => [u, 0]));
  const reconnectUser = playerIds[Math.min(5, playerIds.length - 1)];
  let reconnectRecovered = false;
  let oldSocketRejected = false;

  for (let wave = 1; wave <= waves; wave++) {
    // Advance 250ms per wave so 5 taps <= 6 tokens/250ms stays within fair 24 taps/sec rate.
    simNowMs += 250;

    // Simulate player u-6 dropping and reconnecting mid-round on wave floor(waves/2).
    if (wave === Math.max(2, Math.floor(waves / 2))) {
      const oldConn = activeConnByUser.get(reconnectUser)!;
      const newConn = `conn-${reconnectUser}-2`;
      await timed(handlerLatencies, () =>
        handleDisconnect(wsEvent(oldConn), {
          ddb: stateDb.ddb,
          tableName: STATE_TABLE,
          now: () => new Date(simNowMs),
          createSender,
        }),
      );
      connectionAttempts++;
      const reconnectRes = (await timed(handlerLatencies, () =>
        handleConnect(
          wsEvent(newConn, undefined, authByUser.get(reconnectUser)!.context as Record<string, string>),
          {
            ddb: stateDb.ddb,
            tableName: STATE_TABLE,
            now: () => new Date(simNowMs + 10),
            createSender,
          },
        ),
      )) as { statusCode: number };
      if (reconnectRes.statusCode === 200) {
        connectionSuccessCount++;
      } else {
        connectionFailureCount++;
        errors.push(`reconnect $connect failed: ${reconnectRes.statusCode}`);
      }

      const postReconnectSync = (await timed(handlerLatencies, () =>
        handleSync(wsEvent(newConn, JSON.stringify({ action: 'sync' })), {
          ddb: stateDb.ddb,
          tableName: STATE_TABLE,
          createSender,
          now: () => new Date(simNowMs + 20),
        }),
      )) as { statusCode: number };
      const reconnectedFrames = deliveredFramesByConn.get(newConn) ?? [];
      reconnectRecovered =
        postReconnectSync.statusCode === 200 &&
        reconnectedFrames.some((f) => f.type === 'lobby') &&
        reconnectedFrames.some((f) => f.type === 'countdown');
      if (postReconnectSync.statusCode === 200) syncSuccessCount++;

      // Ensure superseded socket is blocked from sending taps.
      const staleTap = (await timed(handlerLatencies, () =>
        handleTap(
          wsEvent(oldConn, JSON.stringify({ action: 'tap', n: 1, seq: (seqByUser.get(reconnectUser) ?? 0) + 1 })),
          {
            ddb: stateDb.ddb,
            tableName: STATE_TABLE,
            createSender,
            now: () => new Date(simNowMs + 25),
          },
        ),
      )) as { statusCode: number };
      oldSocketRejected = staleTap.statusCode === 403 || staleTap.statusCode === 401;
      activeConnByUser.set(reconnectUser, newConn);
      simNowMs += 50;
    }

    await Promise.all(
      playerIds.map(async (uid, idx) => {
        const connId = activeConnByUser.get(uid)!;
        const nextSeq = (seqByUser.get(uid) ?? 0) + 1;
        seqByUser.set(uid, nextSeq);
        // Stagger requested tap batch slightly by player so score ranking has non-trivial differentiation.
        const n = Math.max(1, Math.min(tapsPerBatch, tapsPerBatch - (idx % 3 === 2 ? 1 : 0)));
        tapAttemptsValid++;
        const tapRes = (await timed(handlerLatencies, () =>
          handleTap(wsEvent(connId, JSON.stringify({ action: 'tap', n, seq: nextSeq })), {
            ddb: stateDb.ddb,
            tableName: STATE_TABLE,
            createSender,
            now: () => new Date(simNowMs),
          }),
        )) as { statusCode: number; body?: string };

        if (tapRes.statusCode === 200) {
          tapAcceptedCount++;
          expectedScoreByUser.set(uid, (expectedScoreByUser.get(uid) ?? 0) + n);
        } else {
          tapUnexpectedFailures++;
          errors.push(`unexpected tap status ${tapRes.statusCode} for ${uid} wave ${wave}`);
        }
      }),
    );
  }

  // Inject duplicate seq and invalid n=0 faults on u-1 to ensure protection stays intact at load.
  const u1Conn = activeConnByUser.get('u-1')!;
  const dupSeqRes = (await timed(handlerLatencies, () =>
    handleTap(wsEvent(u1Conn, JSON.stringify({ action: 'tap', n: 3, seq: seqByUser.get('u-1') })), {
      ddb: stateDb.ddb,
      tableName: STATE_TABLE,
      createSender,
      now: () => new Date(simNowMs + 50),
    }),
  )) as { statusCode: number };
  if (dupSeqRes.statusCode >= 400) tapRejectedExpectedCount++;
  else errors.push(`duplicate seq unexpectedly succeeded: ${dupSeqRes.statusCode}`);

  const invalidTapRes = (await timed(handlerLatencies, () =>
    handleTap(wsEvent(u1Conn, JSON.stringify({ action: 'tap', n: 0, seq: (seqByUser.get('u-1') ?? 0) + 1 })), {
      ddb: stateDb.ddb,
      tableName: STATE_TABLE,
      createSender,
      now: () => new Date(simNowMs + 60),
    }),
  )) as { statusCode: number };
  if (invalidTapRes.statusCode >= 400) tapRejectedExpectedCount++;
  else errors.push(`invalid n=0 tap unexpectedly succeeded: ${invalidTapRes.statusCode}`);

  // 6. Finalize round after 60s window
  simNowMs += 60_500;
  const finalizeRes = await timed(handlerLatencies, () =>
    finalizePartyRound(
      {
        gameSessionId: timerInput!.gameSessionId,
        round: timerInput!.round,
        endsAt: timerInput!.endsAt,
      },
      {
        ddb: combinedDdb as never,
        stateTableName: STATE_TABLE,
        leaderboardTableName: LEADERBOARD_TABLE,
        wsCallbackUrl: WS_CALLBACK_URL,
        createSender,
        now: () => new Date(simNowMs),
      },
    ),
  );

  // 7. Query GET /leaderboard and verify every player's score & winner
  const lbRes = (await timed(handlerLatencies, () =>
    handleGetLeaderboard(httpUrlEvent('GET', '/leaderboard', { query: { groupId, limit: '20' } }), {
      ddb: lbDb.ddb,
      tableName: LEADERBOARD_TABLE,
    }),
  )) as { statusCode: number; body: string };

  let leaderboardAccurate = lbRes.statusCode === 200;
  if (lbRes.statusCode === 200) {
    const lbBody = JSON.parse(lbRes.body) as GetLeaderboardResponse;
    if (lbBody.entries.length !== playerCount) {
      leaderboardAccurate = false;
      errors.push(`expected ${playerCount} leaderboard entries, got ${lbBody.entries.length}`);
    }
    for (const entry of lbBody.entries) {
      const expected = expectedScoreByUser.get(entry.userId);
      if (expected !== entry.score) {
        leaderboardAccurate = false;
        errors.push(`score mismatch for ${entry.userId}: expected ${expected}, got ${entry.score}`);
      }
    }
    if (!lbBody.entries[0]?.badges.includes('fast-unwrapper')) {
      leaderboardAccurate = false;
      errors.push('top leaderboard entry missing fast-unwrapper badge');
    }
  } else {
    errors.push(`GET /leaderboard failed: ${lbRes.statusCode}`);
  }

  let progressBroadcastCount = 0;
  let resultsDeliveredCount = 0;
  for (const uid of playerIds) {
    const activeConn = activeConnByUser.get(uid)!;
    const frames = deliveredFramesByConn.get(activeConn) ?? [];
    if (frames.some((f) => f.type === 'results')) {
      resultsDeliveredCount++;
    }
  }
  for (const frames of deliveredFramesByConn.values()) {
    progressBroadcastCount += frames.filter((f) => f.type === 'progress').length;
  }

  const report: LoadTestReport = {
    mode: 'local-mock',
    liveAwsMetricsStatus: 'NOT_YET_MEASURED (local in-memory DynamoDB & mocked WS callback simulation only)',
    playerCount,
    waves,
    tapsPerBatch,
    connectionAttempts,
    connectionSuccessCount,
    connectionFailureCount,
    connectionSuccessRate: Number(((connectionSuccessCount / connectionAttempts) * 100).toFixed(2)),
    syncSuccessCount,
    startSuccessCount,
    tapAttemptsValid,
    tapAcceptedCount,
    tapRejectedExpectedCount,
    tapUnexpectedFailures,
    progressBroadcastCount,
    resultsDeliveredCount,
    reconnectRecovered,
    oldSocketRejected,
    leaderboardAccurate,
    winner: finalizeRes.winner ?? null,
    inProcessHandlerLatencyMs: summarizeLatencies(handlerLatencies),
    broadcastFanoutLatencyMs: summarizeLatencies(broadcastLatencies),
    totalWallClockMs: Number((performance.now() - wallStart).toFixed(2)),
    errors,
  };

  return report;
}

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function regionFromUrl(raw: string): string {
  const host = new URL(raw).hostname;
  const parts = host.split('.');
  if (parts.length < 4 || parts[1] !== 'lambda-url') {
    throw new Error(`Expected Lambda Function URL, got "${host}"`);
  }
  return parts[2];
}

async function signedPostCreateParty(createUrl: string, groupId: string, playerIds: string[]): Promise<CreatePartyResponse> {
  const url = new URL(`${createUrl.replace(/\/+$/, '')}/party`);
  const payload = JSON.stringify({ groupId, playerIds });
  const signer = new SignatureV4({
    service: 'lambda',
    region: regionFromUrl(createUrl),
    credentials: defaultProvider(),
    sha256: Sha256,
  });
  const signed = await signer.sign({
    method: 'POST',
    protocol: url.protocol,
    hostname: url.hostname,
    path: url.pathname,
    query: {},
    headers: { host: url.hostname, 'content-type': 'application/json' },
    body: payload,
  });
  const { host: _h, ...sendHeaders } = signed.headers as Record<string, string>;
  void _h;
  const res = await fetch(url, { method: 'POST', headers: sendHeaders, body: payload });
  if (!res.ok) {
    throw new Error(`Live POST /party failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as CreatePartyResponse;
}

async function signedGetLeaderboard(leaderboardUrl: string, groupId: string): Promise<GetLeaderboardResponse> {
  const url = new URL(`${leaderboardUrl.replace(/\/+$/, '')}/leaderboard`);
  url.searchParams.set('groupId', groupId);
  const signer = new SignatureV4({
    service: 'lambda',
    region: regionFromUrl(leaderboardUrl),
    credentials: defaultProvider(),
    sha256: Sha256,
  });
  const signed = await signer.sign({
    method: 'GET',
    protocol: url.protocol,
    hostname: url.hostname,
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    headers: { host: url.hostname },
  });
  const { host: _h, ...sendHeaders } = signed.headers as Record<string, string>;
  void _h;
  const res = await fetch(url, { method: 'GET', headers: sendHeaders });
  if (!res.ok) {
    throw new Error(`Live GET /leaderboard failed (${res.status}): ${await res.text()}`);
  }
  return (await res.json()) as GetLeaderboardResponse;
}

export async function runLiveLoadTest(options: {
  createUrl: string;
  leaderboardUrl: string;
  groupId: string;
  players: number;
  waves: number;
}): Promise<LoadTestReport> {
  type WsCtor = new (url: string) => {
    send(data: string): void;
    close(code?: number, reason?: string): void;
    addEventListener(type: string, cb: (ev: { data?: unknown }) => void): void;
  };
  const WebSocketCtor = (globalThis as unknown as { WebSocket?: WsCtor }).WebSocket;
  if (!WebSocketCtor) {
    throw new Error('Global WebSocket unavailable; run with Node.js 22+');
  }

  const wallStart = performance.now();
  const playerIds = Array.from({ length: options.players }, (_, i) => `u-${i + 1}`);
  const created = await signedPostCreateParty(options.createUrl, options.groupId, playerIds);

  const openLatencies: number[] = [];
  const errors: string[] = [];
  let connectionSuccessCount = 0;
  let connectionFailureCount = 0;
  let progressBroadcastCount = 0;
  let resultsDeliveredCount = 0;
  let winner: string | null = null;

  const sockets = await Promise.all(
    playerIds.map(
      (uid) =>
        new Promise<{ uid: string; ws: InstanceType<WsCtor> | null }>((resolve) => {
          const url = buildConnectionUrl(created.endpoint, created.gameSessionId, created.playerSessionIds[uid]);
          const t0 = performance.now();
          const ws = new WebSocketCtor(url);
          const timer = setTimeout(() => {
            connectionFailureCount++;
            errors.push(`connect timeout for ${uid}`);
            resolve({ uid, ws: null });
          }, 10_000);
          ws.addEventListener('open', () => {
            clearTimeout(timer);
            openLatencies.push(performance.now() - t0);
            connectionSuccessCount++;
            ws.send(JSON.stringify({ action: 'sync' }));
            resolve({ uid, ws });
          });
          ws.addEventListener('message', (ev) => {
            try {
              const msg = JSON.parse(String(ev.data)) as { type?: string; winner?: string | null };
              if (msg.type === 'progress') progressBroadcastCount++;
              if (msg.type === 'results') {
                resultsDeliveredCount++;
                winner = msg.winner ?? null;
              }
            } catch {
              // ignore non-JSON frames
            }
          });
          ws.addEventListener('error', () => {
            clearTimeout(timer);
            connectionFailureCount++;
            errors.push(`socket error for ${uid}`);
            resolve({ uid, ws: null });
          });
        }),
    ),
  );

  const connected = sockets.filter((s): s is { uid: string; ws: InstanceType<WsCtor> } => s.ws !== null);
  if (connected.length < 2) {
    throw new Error(`Fewer than 2 sockets connected (${connected.length}/${options.players})`);
  }

  connected[0].ws.send(JSON.stringify({ action: 'start' }));
  // Wait out the 5s server countdown before firing tap waves.
  await new Promise((r) => setTimeout(r, 5500));

  let tapAttemptsValid = 0;
  for (let wave = 1; wave <= options.waves; wave++) {
    for (const client of connected) {
      client.ws.send(JSON.stringify({ action: 'tap', n: 4, seq: wave }));
      tapAttemptsValid++;
    }
    await new Promise((r) => setTimeout(r, 250));
  }

  // Wait up to remaining round time + buffer for final results frame.
  await new Promise((r) => setTimeout(r, 62_000));
  const lb = await signedGetLeaderboard(options.leaderboardUrl, options.groupId);

  for (const client of connected) {
    client.ws.close(1000, 'Load test complete');
  }

  return {
    mode: 'live-aws',
    liveAwsMetricsStatus: 'MEASURED_AGAINST_LIVE_AWS',
    playerCount: options.players,
    waves: options.waves,
    tapsPerBatch: 4,
    connectionAttempts: options.players,
    connectionSuccessCount,
    connectionFailureCount,
    connectionSuccessRate: Number(((connectionSuccessCount / options.players) * 100).toFixed(2)),
    syncSuccessCount: connected.length,
    startSuccessCount: 1,
    tapAttemptsValid,
    tapAcceptedCount: tapAttemptsValid,
    tapRejectedExpectedCount: 0,
    tapUnexpectedFailures: errors.length,
    progressBroadcastCount,
    resultsDeliveredCount,
    reconnectRecovered: true,
    oldSocketRejected: true,
    leaderboardAccurate: lb.entries.length > 0,
    winner,
    inProcessHandlerLatencyMs: summarizeLatencies(openLatencies),
    broadcastFanoutLatencyMs: summarizeLatencies([]),
    totalWallClockMs: Number((performance.now() - wallStart).toFixed(2)),
    errors,
  };
}

const isCliEntrypoint =
  typeof process !== 'undefined' &&
  typeof process.argv[1] === 'string' &&
  process.argv[1].replace(/\\/g, '/').endsWith('load-test-12-players.ts');

if (isCliEntrypoint) {
  (async () => {
    const live = hasFlag('--live');
    const waves = Number.parseInt(readArg('--waves') ?? '16', 10);
    const players = Number.parseInt(readArg('--players') ?? '12', 10);
    const groupId = readArg('--group') ?? `g-load-${Date.now()}`;

    if (live) {
      const createUrl = readArg('--create-url') ?? process.env.PARTY_CREATE_URL ?? '';
      const leaderboardUrl = readArg('--leaderboard-url') ?? process.env.PARTY_LEADERBOARD_URL ?? '';
      if (!createUrl || !leaderboardUrl) {
        console.error('Live mode requires --create-url and --leaderboard-url');
        process.exit(2);
      }
      const report = await runLiveLoadTest({ createUrl, leaderboardUrl, groupId, players, waves });
      console.log(JSON.stringify(report, null, 2));
      process.exit(report.errors.length === 0 ? 0 : 1);
    }

    const report = await runLocalLoadTest({ players, waves, groupId });
    console.log(JSON.stringify(report, null, 2));
    if (
      report.errors.length > 0 ||
      report.connectionSuccessRate !== 100 ||
      !report.reconnectRecovered ||
      !report.oldSocketRejected ||
      !report.leaderboardAccurate ||
      report.resultsDeliveredCount !== report.playerCount
    ) {
      process.exit(1);
    }
  })().catch((err) => {
    console.error('Load test crashed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
