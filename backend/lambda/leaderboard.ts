/**
 * The only function allowed to call account C's GET /leaderboard (signed for its Region,
 * following nextToken). Until LEADERBOARD_URL is set, uses mock totals for the group's members.
 *
 * - AppSync field leaderboard(groupId): the group's running totals across every party round.
 *   Members only: we check membership here, because account C's GET /leaderboard can't.
 * - Internal action "unlockedWishes": how much of the giftee's wishlist a Santa has unlocked in
 *   the party (shared/hints.ts). Called by the myGifteeWishlist pipeline, after it has checked
 *   the kickoff and loaded the caller's own assignment, and by the giftIdeas function, so ideas
 *   use only unlocked wishes. Never reachable by players directly.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { callerId, ddb, GameError, loadMembers, requireMember, tableNames } from './shared/data';
import { GifteeWishlist, UnlockedWishesRequest, unlockLevel, unlockWishes, type UnlockLevel } from './shared/hints';
import { buildLeaderboard, LeaderboardEntry, mockLeaderboard, parseLeaderboardPage, PartyLeaderboardEntry } from './shared/leaderboard';
import { signedGetJson } from './shared/signed-fetch';

const PAGE_SIZE = 100;
const MAX_PAGES = 20;

const unavailable = () => new GameError("The leaderboard isn't available right now. Try again in a moment.", 'LeaderboardUnavailable');

type Args = { groupId: string };

export const handler = async (event: AppSyncResolverEvent<Args> | UnlockedWishesRequest) =>
  'action' in event && event.action === 'unlockedWishes' ? unlockedWishes(event) : leaderboard(event as AppSyncResolverEvent<Args>);

async function leaderboard(event: AppSyncResolverEvent<Args>): Promise<LeaderboardEntry[]> {
  const caller = callerId(event);
  const { groupId } = event.arguments;
  await requireMember(groupId, caller);
  return loadLeaderboard(groupId);
}

async function unlockedWishes(req: UnlockedWishesRequest): Promise<GifteeWishlist | null> {
  const { groupId, santaId, gifteeId } = req;
  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.wishlists, Key: { groupId, userId: gifteeId }, ConsistentRead: true }),
  );
  if (!Item) return null;

  // If account C can't be reached, fall back to the kickoff level rather than failing the envelope.
  let level: UnlockLevel = 'KICKOFF';
  try {
    const entries = await loadLeaderboard(groupId);
    level = unlockLevel(entries.find((e) => e.userId === santaId));
  } catch (err) {
    console.error(JSON.stringify({ event: 'hints_fallback', reason: (err as Error).name }));
  }
  const unlocked = unlockWishes((Item.items as string[] | undefined) ?? [], level);
  console.log(JSON.stringify({ event: 'giftee_wishes', level, unlocked: unlocked.items.length, locked: unlocked.lockedCount }));
  return { userId: gifteeId, groupId, updatedAt: Item.updatedAt as string, ...unlocked };
}

async function loadLeaderboard(groupId: string): Promise<LeaderboardEntry[]> {
  const members = await loadMembers(groupId);
  const baseUrl = process.env.LEADERBOARD_URL;
  if (!baseUrl) return mockLeaderboard(members);

  const entries: PartyLeaderboardEntry[] = [];
  let nextToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = new URL(`${baseUrl}/leaderboard`);
    url.searchParams.set('groupId', groupId);
    url.searchParams.set('limit', String(PAGE_SIZE));
    if (nextToken) url.searchParams.set('nextToken', nextToken);

    let res: Awaited<ReturnType<typeof signedGetJson>>;
    try {
      res = await signedGetJson(url.toString());
    } catch (err) {
      console.error(JSON.stringify({ event: 'leaderboard_error', reason: (err as Error).name }));
      throw unavailable();
    }
    if (res.status !== 200) {
      console.error(JSON.stringify({ event: 'leaderboard_error', status: res.status }));
      throw unavailable();
    }
    const parsed = parseLeaderboardPage(res.body, groupId);
    if (!parsed) {
      console.error(JSON.stringify({ event: 'leaderboard_error', reason: 'bad_response' }));
      throw unavailable();
    }
    entries.push(...parsed.entries);
    nextToken = parsed.nextToken;
    if (!nextToken) return buildLeaderboard(entries, members);
  }
  // Never return a partial list.
  console.error(JSON.stringify({ event: 'leaderboard_error', reason: 'too_many_pages' }));
  throw unavailable();
}
