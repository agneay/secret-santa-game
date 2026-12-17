import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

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
