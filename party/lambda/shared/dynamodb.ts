import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { LeaderboardEntryItem, PlayerItem } from './types';

let cachedDdb: DynamoDBDocumentClient | undefined;

export function getDdbClient(): DynamoDBDocumentClient {
  if (!cachedDdb) {
    cachedDdb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    });
  }
  return cachedDdb;
}

export function requireTableName(envVar: string): string {
  const value = process.env[envVar]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable ${envVar}`);
  }
  return value;
}

export const partyKeys = {
  groupParty: (groupId: string) => ({ PK: `GROUP#${groupId}` as const, SK: 'PARTY' as const }),
  partyMeta: (partyId: string) => ({ PK: `PARTY#${partyId}` as const, SK: 'META' as const }),
  player: (partyId: string, userId: string) => ({
    PK: `PARTY#${partyId}` as const,
    SK: `PLAYER#${userId}` as const,
  }),
  connection: (connectionId: string) => ({ PK: `CONN#${connectionId}` as const, SK: 'META' as const }),
};

export async function queryPartyPlayers(
  ddb: DynamoDBDocumentClient,
  tableName: string,
  partyId: string,
): Promise<PlayerItem[]> {
  const players: PlayerItem[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await ddb.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `PARTY#${partyId}`,
          ':prefix': 'PLAYER#',
        },
        ConsistentRead: true,
        ExclusiveStartKey: startKey,
      }),
    );
    players.push(...((res.Items ?? []) as PlayerItem[]));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return players;
}

export async function queryGroupLeaderboard(
  ddb: DynamoDBDocumentClient,
  tableName: string,
  groupId: string,
): Promise<LeaderboardEntryItem[]> {
  const items: LeaderboardEntryItem[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await ddb.send(
      new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'groupId = :gid',
        ExpressionAttributeValues: {
          ':gid': groupId,
        },
        ConsistentRead: true,
        ExclusiveStartKey: startKey,
      }),
    );
    items.push(...((res.Items ?? []) as LeaderboardEntryItem[]));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return items;
}
