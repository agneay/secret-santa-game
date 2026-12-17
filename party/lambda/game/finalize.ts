import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import { formatResultsMessage } from '../shared/responses';
import type { LeaderboardEntry, LeaderboardEntryItem, PartyMetaItem } from '../shared/types';
import { validateId } from '../shared/validation';
import { broadcastToParty } from '../utils/broadcast';
import { type ConnectionSender, createConnectionSender } from '../utils/websocket-management';
import { type BadgeConfig, calculatePartyResults, DEFAULT_BADGE_CONFIG } from './scoring';

export interface FinalizeEvent {
  gameSessionId?: string;
  partyId?: string;
  round?: number;
  endsAt?: string;
}

export interface FinalizeOutput {
  status: 'COMPLETED' | 'ALREADY_COMPLETED' | 'SKIPPED';
  partyId: string;
  groupId?: string;
  winner?: string | null;
  entries?: LeaderboardEntry[];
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

export async function finalizePartyRound(event: FinalizeEvent, deps: FinalizeDeps): Promise<FinalizeOutput> {
  const partyId = validateId(event.partyId ?? event.gameSessionId, 'partyId');
  const nowIso = (deps.now ?? (() => new Date()))().toISOString();

  const metaRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.stateTableName,
      Key: partyKeys.partyMeta(partyId),
      ConsistentRead: true,
    }),
  );
  const meta = metaRes.Item as PartyMetaItem | undefined;
  if (!meta) {
    return { status: 'SKIPPED', partyId };
  }

  if (meta.status === 'COMPLETED') {
    console.log(JSON.stringify({ event: 'party_finalize_idempotent', partyId, groupId: meta.groupId }));
    return {
      status: 'ALREADY_COMPLETED',
      partyId,
      groupId: meta.groupId,
      winner: meta.winnerId ?? null,
    };
  }

  if (meta.status !== 'RUNNING' && meta.status !== 'FINALIZING') {
    console.warn(JSON.stringify({ event: 'party_finalize_skipped', partyId, status: meta.status }));
    return { status: 'SKIPPED', partyId, groupId: meta.groupId };
  }

  if (meta.status === 'RUNNING') {
    try {
      await deps.ddb.send(
        new UpdateCommand({
          TableName: deps.stateTableName,
          Key: partyKeys.partyMeta(partyId),
          UpdateExpression: 'SET #status = :finalizing, updatedAt = :nowIso',
          ConditionExpression: 'attribute_exists(PK) AND #status = :running',
          ExpressionAttributeNames: { '#status': 'status' },
          ExpressionAttributeValues: {
            ':finalizing': 'FINALIZING',
            ':running': 'RUNNING',
            ':nowIso': nowIso,
          },
        }),
      );
    } catch (err) {
      if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
        throw err;
      }
      const recheck = await deps.ddb.send(
        new GetCommand({
          TableName: deps.stateTableName,
          Key: partyKeys.partyMeta(partyId),
          ConsistentRead: true,
        }),
      );
      const latest = recheck.Item as PartyMetaItem | undefined;
      if (latest?.status === 'COMPLETED') {
        return {
          status: 'ALREADY_COMPLETED',
          partyId,
          groupId: latest.groupId,
          winner: latest.winnerId ?? null,
        };
      }
      if (!latest || (latest.status !== 'FINALIZING' && latest.status !== 'RUNNING')) {
        return { status: 'SKIPPED', partyId, groupId: meta.groupId };
      }
    }
  }

  const players = await queryPartyPlayers(deps.ddb, deps.stateTableName, partyId);
  const ranked = calculatePartyResults(players, deps.badgeConfig ?? DEFAULT_BADGE_CONFIG);

  // Idempotently persist leaderboard entries and player badges.
  for (const entry of ranked.entries) {
    const lbItem: LeaderboardEntryItem = {
      groupId: meta.groupId,
      userId: entry.userId,
      score: entry.score,
      badges: entry.badges,
      partyId,
      updatedAt: nowIso,
    };
    await deps.ddb.send(
      new PutCommand({
        TableName: deps.leaderboardTableName,
        Item: lbItem,
      }),
    );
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

  // Transition FINALIZING -> COMPLETED conditionally so only one execution broadcasts final results.
  try {
    await deps.ddb.send(
      new UpdateCommand({
        TableName: deps.stateTableName,
        Key: partyKeys.partyMeta(partyId),
        UpdateExpression: 'SET #status = :completed, winnerId = :winner, finalizedAt = :nowIso, updatedAt = :nowIso',
        ConditionExpression: 'attribute_exists(PK) AND #status = :finalizing',
        ExpressionAttributeNames: { '#status': 'status' },
        ExpressionAttributeValues: {
          ':completed': 'COMPLETED',
          ':finalizing': 'FINALIZING',
          ':winner': ranked.winner,
          ':nowIso': nowIso,
        },
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name === 'ConditionalCheckFailedException') {
      return {
        status: 'ALREADY_COMPLETED',
        partyId,
        groupId: meta.groupId,
        winner: ranked.winner,
      };
    }
    throw err;
  }

  if (deps.wsCallbackUrl && deps.createSender) {
    const sender = deps.createSender(deps.wsCallbackUrl);
    await broadcastToParty({
      players,
      payload: formatResultsMessage(meta.round ?? 1, ranked.entries, ranked.winner, nowIso),
      sender,
      ddb: deps.ddb,
      tableName: deps.stateTableName,
      nowIso,
    });
  }

  console.log(
    JSON.stringify({
      event: 'party_finalized',
      partyId,
      groupId: meta.groupId,
      winner: ranked.winner,
      players: ranked.entries.length,
    }),
  );

  return {
    status: 'COMPLETED',
    partyId,
    groupId: meta.groupId,
    winner: ranked.winner,
    entries: ranked.entries,
  };
}

export const handler = async (event: FinalizeEvent): Promise<FinalizeOutput> => {
  return finalizePartyRound(event, {
    ddb: getDdbClient(),
    stateTableName: requireTableName('PARTY_STATE_TABLE'),
    leaderboardTableName: requireTableName('LEADERBOARD_TABLE'),
    wsCallbackUrl: process.env.WEBSOCKET_CALLBACK_URL?.trim() || undefined,
    createSender: createConnectionSender,
  });
};
