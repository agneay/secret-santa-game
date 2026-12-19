/**
 * giftIdeas(groupId): gift ideas for the caller's giftee, from the giftee's wishlist and the
 * group's budget. Only after the kickoff (REVEALED). The giftee never learns who asked.
 * Uses only the wishes the caller has unlocked in the party (asked of the leaderboard function,
 * the one allowed to read the scores); if that fails, only the first wish (the kickoff level).
 * Calls Deeraj's POST /ideas in account D. Until AI_BASE_URL is set, returns mock ideas.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { callerId, ddb, loadGroup, requireMember, tableNames, type AssignmentItem } from './shared/data';
import { gifteeFor, MAX_IDEAS, mockIdeas } from './shared/gift-ideas';
import { GifteeWishlist, UnlockedWishesRequest, unlockWishes } from './shared/hints';
import { invokeFunctionJson, signedPostJson } from './shared/signed-fetch';

export const handler = async (event: AppSyncResolverEvent<{ groupId: string }>): Promise<string[]> => {
  const caller = callerId(event);
  const { groupId } = event.arguments;

  const [group] = await Promise.all([loadGroup(groupId), requireMember(groupId, caller)]);
  const { Item: assignment } = await ddb.send(
    new GetCommand({ TableName: tableNames.assignments, Key: { groupId, giverId: caller }, ConsistentRead: true }),
  );
  const giftee = gifteeFor(group, assignment as AssignmentItem | undefined);

  const wishlist = await unlockedWishlist({ action: 'unlockedWishes', groupId, santaId: caller, gifteeId: giftee });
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

async function unlockedWishlist(req: UnlockedWishesRequest): Promise<string[]> {
  const fnName = process.env.LEADERBOARD_FUNCTION_NAME;
  if (fnName) {
    try {
      const unlocked = await invokeFunctionJson<GifteeWishlist | null>(fnName, req);
      return unlocked?.items ?? [];
    } catch (err) {
      console.error(JSON.stringify({ event: 'hints_fallback', reason: (err as Error).name }));
    }
  }
  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.wishlists, Key: { groupId: req.groupId, userId: req.gifteeId } }),
  );
  return unlockWishes((Item?.items as string[] | undefined) ?? [], 'KICKOFF').items;
}
