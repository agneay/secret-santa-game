/**
 * giftIdeas(groupId): gift ideas for the caller's own wishlist, within the group's budget.
 * Calls Deeraj's POST /ideas in account D. Until AI_BASE_URL is set, returns mock ideas.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { callerId, ddb, loadGroup, requireMember, tableNames } from './shared/data';
import { signedPostJson } from './shared/signed-fetch';

const MAX_IDEAS = 5;

export const handler = async (event: AppSyncResolverEvent<{ groupId: string }>): Promise<string[]> => {
  const caller = callerId(event);
  const { groupId } = event.arguments;

  const [group] = await Promise.all([loadGroup(groupId), requireMember(groupId, caller)]);
  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.wishlists, Key: { groupId, userId: caller } }),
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

function mockIdeas(wishlist: string[], budget: number, currency: string): string[] {
  return wishlist
    .slice(0, MAX_IDEAS)
    .map((item) => `[mock] Something like "${item}", around ${currency} ${Math.round(budget * 0.8)}`);
}
