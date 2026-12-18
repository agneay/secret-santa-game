import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import { formatErrorMessage, formatResultsMessage } from '../shared/responses';
import type { LeaderboardEntry, LeaderboardEntryItem, PartyMetaItem } from '../shared/types';
import { parseIsoTimestamp, parseRoundNumber, validateId } from '../shared/validation';
import { type BroadcastSummary, broadcastToParty } from '../utils/broadcast';
import { type ConnectionSender, createConnectionSender } from '../utils/websocket-management';
import { type BadgeConfig, calculatePartyResults, DEFAULT_BADGE_CONFIG } from './scoring';

export class BroadcastIncompleteError extends Error {
  readonly summary: BroadcastSummary;

  constructor(summary: BroadcastSummary) {
    super(`Results broadcast failed for ${summary.failed} of ${summary.total} connections`);
    this.name = 'BroadcastIncompleteError';
    this.summary = summary;
  }
}

export interface FinalizeEvent {
  action?: 'finalize' | 'recordFailure';
  gameSessionId?: string;
  partyId?: string;
  groupId?: string;
  round?: unknown;
  endsAt?: unknown;
  errorInfo?: {
    Error?: string;
    Cause?: string;
  };
}

export interface FinalizeOutput {
  status: 'COMPLETED' | 'ALREADY_COMPLETED' | 'SKIPPED' | 'SKIPPED_STALE_ROUND' | 'FAILURE_RECORDED';
  partyId: string;
  groupId?: string;
  round?: number;
  winner?: string | null;
  entries?: LeaderboardEntry[];
  broadcastRetried?: boolean;
  broadcastSummary?: BroadcastSummary;
}

export interface FinalizeDeps {
  ddb: DynamoDBDocumentClient;
  stateTableName: string;
  leaderboardTableName: string;
  wsCallbackUrl?: string;
  createSender?: (endpoint: string) => ConnectionSender;
  badgeConfig?: BadgeConfig;
  now?: () => Date;
}

function isMatchingRound(meta: PartyMetaItem, round: number, endsAt: string): boolean {
  return meta.round === round && meta.endsAt === endsAt;
}

function sanitizeErrorSummary(errorInfo?: { Error?: string; Cause?: string }): string {
  const errName = errorInfo?.Error ? String(errorInfo.Error).slice(0, 80) : 'FinalizeError';
  const cause = errorInfo?.Cause ? String(errorInfo.Cause).slice(0, 120) : '';
  return cause ? `${errName}: ${cause}` : errName;
}

async function readMetaConsistent(
  ddb: DynamoDBDocumentClient,
  tableName: string,
  partyId: string,
): Promise<PartyMetaItem | undefined> {
  const res = await ddb.send(
    new GetCommand({
      TableName: tableName,
      Key: partyKeys.partyMeta(partyId),
      ConsistentRead: true,
    }),
  );
  return res.Item as PartyMetaItem | undefined;
}

async function recordBroadcastDelivered(
  ddb: DynamoDBDocumentClient,
  tableName: string,
  partyId: string,
  round: number,
  endsAt: string,
  summary: BroadcastSummary,
  nowIso: string,
): Promise<void> {
  try {
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: partyKeys.partyMeta(partyId),
        UpdateExpression: 'SET resultsBroadcastAt = :nowIso, resultsBroadcastSummary = :summary, updatedAt = :nowIso',
        ConditionExpression:
          'attribute_exists(PK) AND #status = :completed AND #round = :expectedRound AND endsAt = :expectedEndsAt AND attribute_not_exists(resultsBroadcastAt)',
        ExpressionAttributeNames: { '#status': 'status', '#round': 'round' },
        ExpressionAttributeValues: {
          ':completed': 'COMPLETED',
          ':expectedRound': round,
          ':expectedEndsAt': endsAt,
          ':nowIso': nowIso,
          ':summary': summary,
        },
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
      throw err;
    }
  }
}

async function upsertCumulativeLeaderboardEntry(params: {
  ddb: DynamoDBDocumentClient;
  leaderboardTableName: string;
  groupId: string;
  partyId: string;
  round: number;
  entry: LeaderboardEntry;
  nowIso: string;
}): Promise<void> {
  const { ddb, leaderboardTableName, groupId, partyId, round, entry, nowIso } = params;
  const roundKey = `${partyId}#r${round}`;

  for (let attempt = 0; attempt < 3; attempt++) {
    const existingRes = await ddb.send(
      new GetCommand({
        TableName: leaderboardTableName,
        Key: { groupId, userId: entry.userId },
        ConsistentRead: true,
      }),
    );
    const existing = existingRes.Item as LeaderboardEntryItem | undefined;
    const appliedKeys = Array.isArray(existing?.appliedRoundKeys)
      ? existing.appliedRoundKeys.filter((k): k is string => typeof k === 'string')
      : [];

    if (appliedKeys.includes(roundKey) || existing?.lastRoundKey === roundKey) {
      return;
    }

    const prevScore =
      typeof existing?.score === 'number' && Number.isFinite(existing.score) ? Math.floor(existing.score) : 0;
    const nextScore = prevScore + entry.score;
    const prevBadges = Array.isArray(existing?.badges)
      ? existing.badges.filter((b): b is string => typeof b === 'string')
      : [];
    const mergedBadges = [...new Set([...prevBadges, ...entry.badges])].sort();
    const prevRoundsPlayed =
      typeof existing?.roundsPlayed === 'number' && Number.isFinite(existing.roundsPlayed)
        ? existing.roundsPlayed
        : existing
          ? 1
          : 0;
    const nextAppliedKeys = [...appliedKeys, roundKey];

    try {
      if (!existing) {
        const lbItem: LeaderboardEntryItem = {
          groupId,
          userId: entry.userId,
          score: nextScore,
          badges: mergedBadges,
          partyId,
          roundsPlayed: 1,
          lastRoundScore: entry.score,
          lastRoundKey: roundKey,
          appliedRoundKeys: nextAppliedKeys,
          updatedAt: nowIso,
        };
        await ddb.send(
          new PutCommand({
            TableName: leaderboardTableName,
            Item: lbItem,
            ConditionExpression: 'attribute_not_exists(groupId)',
          }),
        );
      } else {
        const hasScore = typeof existing.score === 'number';
        const hasLastRoundKey = typeof existing.lastRoundKey === 'string';
        const scoreCond = hasScore ? 'score = :expectedScore' : 'attribute_not_exists(score)';
        const roundCond = hasLastRoundKey ? 'lastRoundKey = :expectedLastRoundKey' : 'attribute_not_exists(lastRoundKey)';

        await ddb.send(
          new UpdateCommand({
            TableName: leaderboardTableName,
            Key: { groupId, userId: entry.userId },
            UpdateExpression:
              'SET partyId = :partyId, score = :nextScore, badges = :badges, ' +
              'roundsPlayed = :roundsPlayed, lastRoundScore = :roundScore, ' +
              'lastRoundKey = :roundKey, appliedRoundKeys = :appliedRoundKeys, updatedAt = :nowIso',
            ConditionExpression: `attribute_exists(groupId) AND ${scoreCond} AND ${roundCond}`,
            ExpressionAttributeValues: {
              ':partyId': partyId,
              ':nextScore': nextScore,
              ':badges': mergedBadges,
              ':roundsPlayed': prevRoundsPlayed + 1,
              ':roundScore': entry.score,
              ':roundKey': roundKey,
              ':appliedRoundKeys': nextAppliedKeys,
              ':nowIso': nowIso,
              ...(hasScore ? { ':expectedScore': existing.score } : {}),
              ...(hasLastRoundKey ? { ':expectedLastRoundKey': existing.lastRoundKey } : {}),
            },
          }),
        );
      }
      return;
    } catch (err) {
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
        throw err;
      }
    }
  }

  throw new Error(`Leaderboard optimistic update conflict for group=${groupId} user=${entry.userId} roundKey=${roundKey}`);
}

export async function recordFinalizeFailure(event: FinalizeEvent, deps: FinalizeDeps): Promise<FinalizeOutput> {
  const partyId = validateId(event.partyId ?? event.gameSessionId, 'partyId');
  const round = parseRoundNumber(event.round);
  const endsAt = parseIsoTimestamp(event.endsAt, 'endsAt');
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const meta = await readMetaConsistent(deps.ddb, deps.stateTableName, partyId);
  if (!meta) {
    return { status: 'SKIPPED', partyId, round };
  }
  if (!isMatchingRound(meta, round, endsAt)) {
    console.warn(
      JSON.stringify({
        event: 'party_finalize_failure_stale_skipped',
        partyId,
        expectedRound: round,
        currentRound: meta.round,
      }),
    );
    return { status: 'SKIPPED_STALE_ROUND', partyId, groupId: meta.groupId, round };
  }
  if (meta.status === 'COMPLETED') {
    return {
      status: 'ALREADY_COMPLETED',
      partyId,
      groupId: meta.groupId,
      round,
      winner: meta.winnerId ?? null,
    };
  }
  if (meta.status !== 'FINALIZING') {
    return { status: 'SKIPPED', partyId, groupId: meta.groupId, round };
  }

  const errorSummary = sanitizeErrorSummary(event.errorInfo);
  try {
    await deps.ddb.send(
      new UpdateCommand({
        TableName: deps.stateTableName,
        Key: partyKeys.partyMeta(partyId),
        UpdateExpression: 'SET finalizeError = :err, finalizeFailedAt = :nowIso, updatedAt = :nowIso',
        ConditionExpression:
          'attribute_exists(PK) AND #status = :finalizing AND #round = :expectedRound AND endsAt = :expectedEndsAt',
        ExpressionAttributeNames: { '#status': 'status', '#round': 'round' },
        ExpressionAttributeValues: {
          ':finalizing': 'FINALIZING',
          ':expectedRound': round,
          ':expectedEndsAt': endsAt,
          ':err': errorSummary,
          ':nowIso': nowIso,
        },
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
      throw err;
    }
    const latest = await readMetaConsistent(deps.ddb, deps.stateTableName, partyId);
    if (!latest) return { status: 'SKIPPED', partyId, round };
    if (!isMatchingRound(latest, round, endsAt)) {
      return { status: 'SKIPPED_STALE_ROUND', partyId, groupId: latest.groupId, round };
    }
    if (latest.status === 'COMPLETED') {
      return {
        status: 'ALREADY_COMPLETED',
        partyId,
        groupId: latest.groupId,
        round,
        winner: latest.winnerId ?? null,
      };
    }
    return { status: 'SKIPPED', partyId, groupId: latest.groupId, round };
  }

  if (deps.wsCallbackUrl && deps.createSender) {
    try {
      const players = await queryPartyPlayers(deps.ddb, deps.stateTableName, partyId);
      const sender = deps.createSender(deps.wsCallbackUrl);
      await broadcastToParty({
        players,
        payload: formatErrorMessage(
          'FINALIZATION_RETRYABLE',
          'Round finalization encountered a temporary failure and is pending recovery',
        ),
        sender,
        ddb: deps.ddb,
        tableName: deps.stateTableName,
        nowIso,
      });
    } catch {
      // Failure metadata was persisted; never fail recording because a client notification failed.
    }
  }

  console.error(
    JSON.stringify({
      event: 'party_finalize_failed_recorded',
      partyId,
      groupId: meta.groupId,
      round,
    }),
  );

  return {
    status: 'FAILURE_RECORDED',
    partyId,
    groupId: meta.groupId,
    round,
  };
}

export async function finalizePartyRound(event: FinalizeEvent, deps: FinalizeDeps): Promise<FinalizeOutput> {
  const partyId = validateId(event.partyId ?? event.gameSessionId, 'partyId');
  const round = parseRoundNumber(event.round);
  const endsAt = parseIsoTimestamp(event.endsAt, 'endsAt');
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  let meta = await readMetaConsistent(deps.ddb, deps.stateTableName, partyId);
  if (!meta) {
    return { status: 'SKIPPED', partyId, round };
  }

  if (!isMatchingRound(meta, round, endsAt)) {
    console.warn(
      JSON.stringify({
        event: 'party_finalize_stale_skipped',
        partyId,
        expectedRound: round,
        currentRound: meta.round,
      }),
    );
    return { status: 'SKIPPED_STALE_ROUND', partyId, groupId: meta.groupId, round };
  }

  if (meta.status !== 'RUNNING' && meta.status !== 'FINALIZING' && meta.status !== 'COMPLETED') {
    console.warn(JSON.stringify({ event: 'party_finalize_skipped', partyId, round, status: meta.status }));
    return { status: 'SKIPPED', partyId, groupId: meta.groupId, round };
  }

  let alreadyCompletedBeforeCall = meta.status === 'COMPLETED';

  if (meta.status === 'RUNNING') {
    try {
      await deps.ddb.send(
        new UpdateCommand({
          TableName: deps.stateTableName,
          Key: partyKeys.partyMeta(partyId),
          UpdateExpression: 'SET #status = :finalizing, updatedAt = :nowIso ADD finalizeAttempts :one',
          ConditionExpression:
            'attribute_exists(PK) AND #status = :running AND #round = :expectedRound AND endsAt = :expectedEndsAt',
          ExpressionAttributeNames: { '#status': 'status', '#round': 'round' },
          ExpressionAttributeValues: {
            ':finalizing': 'FINALIZING',
            ':running': 'RUNNING',
            ':expectedRound': round,
            ':expectedEndsAt': endsAt,
            ':one': 1,
            ':nowIso': nowIso,
          },
        }),
      );
    } catch (err) {
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
        throw err;
      }
      const latest = await readMetaConsistent(deps.ddb, deps.stateTableName, partyId);
      if (!latest) return { status: 'SKIPPED', partyId, round };
      if (!isMatchingRound(latest, round, endsAt)) {
        return { status: 'SKIPPED_STALE_ROUND', partyId, groupId: latest.groupId, round };
      }
      meta = latest;
      if (latest.status === 'COMPLETED') {
        alreadyCompletedBeforeCall = true;
      } else if (latest.status !== 'FINALIZING') {
        return { status: 'SKIPPED', partyId, groupId: latest.groupId, round };
      }
    }
  } else if (meta.status === 'FINALIZING') {
    try {
      await deps.ddb.send(
        new UpdateCommand({
          TableName: deps.stateTableName,
          Key: partyKeys.partyMeta(partyId),
          UpdateExpression: 'SET updatedAt = :nowIso ADD finalizeAttempts :one',
          ConditionExpression:
            'attribute_exists(PK) AND #status = :finalizing AND #round = :expectedRound AND endsAt = :expectedEndsAt',
          ExpressionAttributeNames: { '#round': 'round', '#status': 'status' },
          ExpressionAttributeValues: {
            ':finalizing': 'FINALIZING',
            ':expectedRound': round,
            ':expectedEndsAt': endsAt,
            ':one': 1,
            ':nowIso': nowIso,
          },
        }),
      );
    } catch (err) {
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
        throw err;
      }
      const latest = await readMetaConsistent(deps.ddb, deps.stateTableName, partyId);
      if (!latest) return { status: 'SKIPPED', partyId, round };
      if (!isMatchingRound(latest, round, endsAt)) {
        return { status: 'SKIPPED_STALE_ROUND', partyId, groupId: latest.groupId, round };
      }
      meta = latest;
      if (latest.status === 'COMPLETED') {
        alreadyCompletedBeforeCall = true;
      } else if (latest.status !== 'FINALIZING') {
        return { status: 'SKIPPED', partyId, groupId: latest.groupId, round };
      }
    }
  }

  // If scores & leaderboard already finished earlier, check whether broadcast delivery already succeeded.
  if (alreadyCompletedBeforeCall && typeof meta.resultsBroadcastAt === 'string' && meta.resultsBroadcastAt.length > 0) {
    console.log(JSON.stringify({ event: 'party_finalize_idempotent', partyId, groupId: meta.groupId, round }));
    return {
      status: 'ALREADY_COMPLETED',
      partyId,
      groupId: meta.groupId,
      round,
      winner: meta.winnerId ?? null,
      broadcastRetried: false,
      broadcastSummary: meta.resultsBroadcastSummary,
    };
  }

  const players = await queryPartyPlayers(deps.ddb, deps.stateTableName, partyId);
  const ranked = calculatePartyResults(players, deps.badgeConfig ?? DEFAULT_BADGE_CONFIG);

  if (!alreadyCompletedBeforeCall) {
    // Idempotently accumulate group leaderboard entries (preserving prior rounds) and update player badges.
    for (const entry of ranked.entries) {
      await upsertCumulativeLeaderboardEntry({
        ddb: deps.ddb,
        leaderboardTableName: deps.leaderboardTableName,
        groupId: meta.groupId,
        partyId,
        round,
        entry,
        nowIso,
      });
      await deps.ddb.send(
        new UpdateCommand({
          TableName: deps.stateTableName,
          Key: partyKeys.player(partyId, entry.userId),
          UpdateExpression: 'SET badges = :badges, updatedAt = :nowIso',
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeValues: {
            ':badges': entry.badges,
            ':nowIso': nowIso,
          },
        }),
      );
    }

    // Conditionally transition FINALIZING -> COMPLETED tied to exact round + endsAt.
    try {
      await deps.ddb.send(
        new UpdateCommand({
          TableName: deps.stateTableName,
          Key: partyKeys.partyMeta(partyId),
          UpdateExpression:
            'SET #status = :completed, winnerId = :winner, finalizedAt = :nowIso, updatedAt = :nowIso ' +
            'REMOVE finalizeError, finalizeFailedAt',
          ConditionExpression:
            'attribute_exists(PK) AND #status = :finalizing AND #round = :expectedRound AND endsAt = :expectedEndsAt',
          ExpressionAttributeNames: { '#status': 'status', '#round': 'round' },
          ExpressionAttributeValues: {
            ':completed': 'COMPLETED',
            ':finalizing': 'FINALIZING',
            ':expectedRound': round,
            ':expectedEndsAt': endsAt,
            ':winner': ranked.winner,
            ':nowIso': nowIso,
          },
        }),
      );
    } catch (err) {
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
        throw err;
      }
      const latest = await readMetaConsistent(deps.ddb, deps.stateTableName, partyId);
      if (!latest) return { status: 'SKIPPED', partyId, round };
      if (!isMatchingRound(latest, round, endsAt)) {
        return { status: 'SKIPPED_STALE_ROUND', partyId, groupId: latest.groupId, round };
      }
      meta = latest;
      if (latest.status !== 'COMPLETED') {
        return { status: 'SKIPPED', partyId, groupId: latest.groupId, round };
      }
      alreadyCompletedBeforeCall = true;
      if (typeof latest.resultsBroadcastAt === 'string' && latest.resultsBroadcastAt.length > 0) {
        return {
          status: 'ALREADY_COMPLETED',
          partyId,
          groupId: latest.groupId,
          round,
          winner: latest.winnerId ?? null,
          broadcastRetried: false,
          broadcastSummary: latest.resultsBroadcastSummary,
        };
      }
    }
  }

  const finalWinner = alreadyCompletedBeforeCall ? (meta.winnerId ?? ranked.winner) : ranked.winner;
  let broadcastSummary: BroadcastSummary | undefined;

  if (deps.wsCallbackUrl && deps.createSender) {
    const sender = deps.createSender(deps.wsCallbackUrl);
    broadcastSummary = await broadcastToParty({
      players,
      payload: formatResultsMessage(round, ranked.entries, finalWinner, nowIso),
      sender,
      ddb: deps.ddb,
      tableName: deps.stateTableName,
      nowIso,
    });

    if (broadcastSummary.failed > 0) {
      console.error(
        JSON.stringify({
          event: 'ws_results_broadcast_incomplete',
          partyId,
          groupId: meta.groupId,
          round,
          failed: broadcastSummary.failed,
          sent: broadcastSummary.sent,
          total: broadcastSummary.total,
        }),
      );
      throw new BroadcastIncompleteError(broadcastSummary);
    }

    await recordBroadcastDelivered(deps.ddb, deps.stateTableName, partyId, round, endsAt, broadcastSummary, nowIso);
  }

  console.log(
    JSON.stringify({
      event: alreadyCompletedBeforeCall ? 'party_results_broadcast_retried' : 'party_finalized',
      partyId,
      groupId: meta.groupId,
      round,
      winner: finalWinner,
      players: ranked.entries.length,
    }),
  );

  return {
    status: 'COMPLETED',
    partyId,
    groupId: meta.groupId,
    round,
    winner: finalWinner,
    entries: ranked.entries,
    broadcastRetried: alreadyCompletedBeforeCall,
    broadcastSummary,
  };
}

export const handler = async (event: FinalizeEvent): Promise<FinalizeOutput> => {
  const deps: FinalizeDeps = {
    ddb: getDdbClient(),
    stateTableName: requireTableName('PARTY_STATE_TABLE'),
    leaderboardTableName: requireTableName('LEADERBOARD_TABLE'),
    wsCallbackUrl: process.env.WEBSOCKET_CALLBACK_URL?.trim() || undefined,
    createSender: createConnectionSender,
  };
  if (event.action === 'recordFailure') {
    return recordFinalizeFailure(event, deps);
  }
  return finalizePartyRound(event, deps);
};
