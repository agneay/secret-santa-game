import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncIdentityCognito, AppSyncResolverEvent } from 'aws-lambda';
import { randomBytes } from 'node:crypto';
import type { Pair } from './draw';

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true },
});

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

export const tableNames = {
  get groups() {
    return requireEnv('GROUPS_TABLE');
  },
  get members() {
    return requireEnv('MEMBERS_TABLE');
  },
  get wishlists() {
    return requireEnv('WISHLISTS_TABLE');
  },
  get assignments() {
    return requireEnv('ASSIGNMENTS_TABLE');
  },
};

/** An error AppSync shows to the player, with a type the client can switch on. */
export class GameError extends Error {
  constructor(message: string, errorType: string) {
    super(message);
    this.name = errorType;
  }
}

export type GroupStatus = 'OPEN' | 'DRAWN' | 'REVEALED';

export interface GroupItem {
  id: string;
  name: string;
  budget: number;
  currency: string;
  organiserId: string;
  offLimits?: Pair[];
  status: GroupStatus;
  revealAt?: string;
}

export interface MemberItem {
  groupId: string;
  userId: string;
  displayName: string;
}

export interface AssignmentItem {
  groupId: string;
  giverId: string;
  receiverId: string;
  receiverName: string;
}

/** The signed-in player's ID, from their Cognito token. Never taken from arguments. */
export function callerId(event: AppSyncResolverEvent<unknown>): string {
  const sub = (event.identity as AppSyncIdentityCognito | null)?.sub;
  if (!sub) throw new GameError('You need to be signed in', 'Unauthorized');
  return sub;
}

export async function loadGroup(groupId: string): Promise<GroupItem> {
  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.groups, Key: { id: groupId }, ConsistentRead: true }),
  );
  if (!Item) throw new GameError('Group not found', 'NotFound');
  return Item as GroupItem;
}

export async function loadMember(groupId: string, userId: string): Promise<MemberItem | undefined> {
  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.members, Key: { groupId, userId }, ConsistentRead: true }),
  );
  return Item as MemberItem | undefined;
}

export async function requireMember(groupId: string, userId: string): Promise<MemberItem> {
  const member = await loadMember(groupId, userId);
  if (!member) throw new GameError("You aren't a member of this group", 'Unauthorized');
  return member;
}

async function queryAll<T>(table: string, groupId: string): Promise<T[]> {
  const items: T[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const page = await ddb.send(
      new QueryCommand({
        TableName: table,
        KeyConditionExpression: 'groupId = :g',
        ExpressionAttributeValues: { ':g': groupId },
        ConsistentRead: true,
        ExclusiveStartKey: startKey,
      }),
    );
    items.push(...((page.Items ?? []) as T[]));
    startKey = page.LastEvaluatedKey;
  } while (startKey);
  return items;
}

export const loadMembers = (groupId: string) => queryAll<MemberItem>(tableNames.members, groupId);
export const loadAssignments = (groupId: string) => queryAll<AssignmentItem>(tableNames.assignments, groupId);

/**
 * Cryptographically strong randomness for the draw, so nobody can predict or game it.
 * 48 random bits scaled to [0, 1). (crypto.randomInt only allows ranges below 2^48.)
 */
export const secureRng = (): number => randomBytes(6).readUIntBE(0, 6) / 2 ** 48;
