import { DeleteCommand, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { cleanupStaleConnection } from '../shared/connection-cleanup';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import { formatErrorMessage, formatProgressMessage, wsResponse } from '../shared/responses';
import type { ConnectionItem, PartyMetaItem, PlayerItem } from '../shared/types';
import { consumeTapTokens, isExpiredEpoch, parseTapPayload, ValidationError } from '../shared/validation';
import { broadcastToParty } from '../utils/broadcast';
import {
  type ConnectionSender,
  createConnectionSender,
  managementEndpointFromContext,
} from '../utils/websocket-management';

export const PROGRESS_THROTTLE_MS = 250;
export const MAX_TAPS_PER_SECOND = 24;

export interface TapDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  createSender: (endpoint: string) => ConnectionSender;
  now?: () => Date;
  maxTapsPerSecond?: number;
  progressThrottleMs?: number;
}

async function sendTapError(
  sender: ConnectionSender,
  deps: Pick<TapDeps, 'ddb' | 'tableName'>,
  conn: ConnectionItem,
  code: string,
  message: string,
  nowIso: string,
): Promise<boolean> {
  const delivery = await sender.postToConnection(conn.connectionId, formatErrorMessage(code, message));
  if (delivery === 'gone') {
    await cleanupStaleConnection(
      deps.ddb,
      deps.tableName,
      { connectionId: conn.connectionId, partyId: conn.partyId, userId: conn.userId },
      nowIso,
    );
    return false;
  }
  return true;
}

export async function handleTap(
  event: APIGatewayProxyWebsocketEventV2,
  deps: TapDeps,
): Promise<APIGatewayProxyResultV2> {
  const { connectionId, domainName, stage } = event.requestContext;
  if (!connectionId || !domainName || !stage) {
    return wsResponse(400, { error: 'Missing WebSocket request context' });
  }

  const nowDate = (deps.now ?? (() => new Date()))();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const nowSec = Math.floor(nowMs / 1000);

  const connRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.connection(connectionId),
      ConsistentRead: true,
    }),
  );
  const conn = connRes.Item as ConnectionItem | undefined;
  if (!conn || isExpiredEpoch(conn.expiresAt, nowSec)) {
    return wsResponse(403, { error: 'Connection is not active' });
  }

  const playerRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.player(conn.partyId, conn.userId),
      ConsistentRead: true,
    }),
  );
  const player = playerRes.Item as PlayerItem | undefined;
  if (!player || isExpiredEpoch(player.expiresAt, nowSec) || player.connectionId !== connectionId) {
    await deps.ddb.send(new DeleteCommand({ TableName: deps.tableName, Key: partyKeys.connection(connectionId) }));
    return wsResponse(403, { error: 'Connection is no longer active' });
  }

  const sender = deps.createSender(managementEndpointFromContext(domainName, stage));

  let payload: ReturnType<typeof parseTapPayload>;
  try {
    payload = parseTapPayload(event.body);
  } catch (err) {
    if (err instanceof ValidationError) {
      const alive = await sendTapError(sender, deps, conn, err.code, err.message, nowIso);
      return alive ? wsResponse(400, { error: err.message }) : wsResponse(410, { error: 'Connection gone' });
    }
    throw err;
  }

  const metaRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.partyMeta(conn.partyId),
      ConsistentRead: true,
    }),
  );
  const meta = metaRes.Item as PartyMetaItem | undefined;
  if (!meta || isExpiredEpoch(meta.expiresAt, nowSec)) {
    await sendTapError(sender, deps, conn, 'PARTY_EXPIRED', 'Party session has expired', nowIso);
    return wsResponse(410, { error: 'Party expired' });
  }
  if (meta.status !== 'RUNNING' || typeof meta.startsAtEpochMs !== 'number' || typeof meta.endsAtEpochMs !== 'number') {
    await sendTapError(sender, deps, conn, 'ROUND_NOT_RUNNING', 'No round is currently running', nowIso);
    return wsResponse(409, { error: 'Round not running' });
  }
  if (nowMs < meta.startsAtEpochMs) {
    await sendTapError(sender, deps, conn, 'ROUND_NOT_STARTED', 'Countdown is still in progress', nowIso);
    return wsResponse(400, { error: 'Round has not started yet' });
  }
  if (nowMs > meta.endsAtEpochMs) {
    await sendTapError(sender, deps, conn, 'ROUND_ENDED', 'The round timer has already ended', nowIso);
    return wsResponse(400, { error: 'Round already ended' });
  }
  if ((player.lastSeq ?? 0) >= payload.seq) {
    await sendTapError(sender, deps, conn, 'DUPLICATE_SEQ', 'Tap sequence already processed', nowIso);
    return wsResponse(409, { error: 'Duplicate or out-of-order sequence number' });
  }

  const maxRate = deps.maxTapsPerSecond ?? MAX_TAPS_PER_SECOND;
  let currentPlayer = player;
  let effectiveTaps = 0;
  let recorded = false;
  let rateLimited = false;

  // Retry once on concurrent lastTapAtMs/tapTokens race so legitimate jittered bursts succeed
  // while rapid floods are strictly bounded by the token bucket & cumulative round cap.
  for (let attempt = 0; attempt < 2 && !recorded; attempt++) {
    const decision = consumeTapTokens({
      requested: payload.n,
      currentTokens: currentPlayer.tapTokens,
      lastTapAtMs: currentPlayer.lastTapAtMs,
      nowMs,
      startsAtEpochMs: meta.startsAtEpochMs,
      endsAtEpochMs: meta.endsAtEpochMs,
      currentScore: typeof currentPlayer.score === 'number' ? currentPlayer.score : 0,
      maxTapsPerSecond: maxRate,
    });
    if (decision.accepted < 1) {
      rateLimited = true;
      break;
    }

    effectiveTaps = decision.accepted;
    const maxPriorScore = decision.maxAllowedScore - effectiveTaps;
    const hasLastTap = typeof currentPlayer.lastTapAtMs === 'number';
    const hasTokens = typeof currentPlayer.tapTokens === 'number';
    const tapCond = hasLastTap ? 'lastTapAtMs = :expectedTapAtMs' : 'attribute_not_exists(lastTapAtMs)';
    const tokensCond = hasTokens ? 'tapTokens = :expectedTokens' : 'attribute_not_exists(tapTokens)';
    try {
      await deps.ddb.send(
        new UpdateCommand({
          TableName: deps.tableName,
          Key: partyKeys.player(conn.partyId, conn.userId),
          UpdateExpression:
            'SET lastSeq = :seq, lastTapAtMs = :nowMs, tapTokens = :nextTokens, updatedAt = :nowIso ADD score :taps',
          ConditionExpression:
            `attribute_exists(PK) AND connectionId = :cid AND (attribute_not_exists(lastSeq) OR lastSeq < :seq) ` +
            `AND ${tapCond} AND ${tokensCond} AND (attribute_not_exists(score) OR score <= :maxPriorScore)`,
          ExpressionAttributeValues: {
            ':seq': payload.seq,
            ':nowMs': nowMs,
            ':nextTokens': decision.nextTokens,
            ':nowIso': nowIso,
            ':taps': effectiveTaps,
            ':cid': connectionId,
            ':maxPriorScore': maxPriorScore,
            ...(hasLastTap ? { ':expectedTapAtMs': currentPlayer.lastTapAtMs } : {}),
            ...(hasTokens ? { ':expectedTokens': currentPlayer.tapTokens } : {}),
          },
        }),
      );
      recorded = true;
    } catch (err) {
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
        throw err;
      }
      const latestRes = await deps.ddb.send(
        new GetCommand({
          TableName: deps.tableName,
          Key: partyKeys.player(conn.partyId, conn.userId),
          ConsistentRead: true,
        }),
      );
      const latest = latestRes.Item as PlayerItem | undefined;
      if (!latest || latest.connectionId !== connectionId) {
        return wsResponse(403, { error: 'Connection is no longer active' });
      }
      if ((latest.lastSeq ?? 0) >= payload.seq) {
        await sendTapError(sender, deps, conn, 'DUPLICATE_SEQ', 'Tap sequence already processed', nowIso);
        return wsResponse(409, { error: 'Duplicate or out-of-order sequence number' });
      }
      currentPlayer = latest;
    }
  }

  if (rateLimited) {
    await sendTapError(sender, deps, conn, 'RATE_LIMITED', 'Tap rate limit exceeded; slow down slightly', nowIso);
    return wsResponse(429, { error: 'Tap rate limit exceeded' });
  }

  if (!recorded) {
    await sendTapError(sender, deps, conn, 'TAP_CONFLICT', 'Concurrent tap update; retry with next sequence', nowIso);
    return wsResponse(409, { error: 'Concurrent tap conflict' });
  }

  // Throttle progress broadcasts to at most once every 250 ms across the party.
  const throttleMs = deps.progressThrottleMs ?? PROGRESS_THROTTLE_MS;
  const cutoff = nowMs - throttleMs;
  let shouldBroadcast = false;
  try {
    await deps.ddb.send(
      new UpdateCommand({
        TableName: deps.tableName,
        Key: partyKeys.partyMeta(conn.partyId),
        UpdateExpression: 'SET lastBroadcastAtMs = :nowMs, updatedAt = :nowIso',
        ConditionExpression:
          '#status = :running AND (attribute_not_exists(lastBroadcastAtMs) OR lastBroadcastAtMs <= :cutoff)',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':nowMs': nowMs,
          ':nowIso': nowIso,
          ':running': 'RUNNING',
          ':cutoff': cutoff,
        },
      }),
    );
    shouldBroadcast = true;
  } catch (err) {
    if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
      throw err;
    }
  }

  if (shouldBroadcast) {
    const players = await queryPartyPlayers(deps.ddb, deps.tableName, conn.partyId);
    const scores: Record<string, number> = {};
    for (const p of players) {
      scores[p.userId] = typeof p.score === 'number' ? p.score : 0;
    }
    await broadcastToParty({
      players,
      payload: formatProgressMessage(meta.round ?? 1, scores, nowIso),
      sender,
      ddb: deps.ddb,
      tableName: deps.tableName,
      nowIso,
    });
  }

  console.log(
    JSON.stringify({
      event: 'ws_tap_accepted',
      partyId: conn.partyId,
      userId: conn.userId,
      seq: payload.seq,
      taps: effectiveTaps,
      broadcast: shouldBroadcast,
    }),
  );
  return wsResponse(200);
}

export const handler = async (event: APIGatewayProxyWebsocketEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    return await handleTap(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
      createSender: createConnectionSender,
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_tap_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to process tap' });
  }
};
