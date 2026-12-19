/**
 * giftIdeas(groupId): gift ideas for the caller's giftee, from the giftee's wishlist and the
 * group's budget. Only after the kickoff (REVEALED). The giftee never learns who asked.
 * Calls Deeraj's POST /ideas in account D. Until AI_BASE_URL is set, returns mock ideas.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { callerId, ddb, loadGroup, requireMember, tableNames, type AssignmentItem } from './shared/data';
import { gifteeFor, MAX_IDEAS, mockIdeas } from './shared/gift-ideas';
import { signedPostJson } from './shared/signed-fetch';

export const handler = async (event: AppSyncResolverEvent<{ groupId: string }>): Promise<string[]> => {
  const caller = callerId(event);
  const { groupId } = event.arguments;

  const [group] = await Promise.all([loadGroup(groupId), requireMember(groupId, caller)]);
  const { Item: assignment } = await ddb.send(
    new GetCommand({ TableName: tableNames.assignments, Key: { groupId, giverId: caller }, ConsistentRead: true }),
  );
  const giftee = gifteeFor(group, assignment as AssignmentItem | undefined);

  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.wishlists, Key: { groupId, userId: giftee } }),
  );
  const wishlist: string[] = (Item?.items as string[] | undefined) ?? [];
  if (wishlist.length === 0) return [];

  const baseUrl = process.env.AI_BASE_URL;
  if (!baseUrl) return mockIdeas(wishlist, group.budget, group.currency);

  const { ideas } = await signedPostJson<{ ideas?: string[] }>(`${baseUrl}/ideas`, {
    wishlist,
    budget: group.budget,
    currency: group.currency,
  });
  return (ideas ?? []).filter((idea) => typeof idea === 'string').slice(0, MAX_IDEAS);
};
