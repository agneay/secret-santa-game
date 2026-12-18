/**
 * leaderboard(groupId): the group's running totals across every party round.
 * Members only: we check membership here, because account C's GET /leaderboard can't.
 * Calls GET /leaderboard in account C (signed for its Region), following nextToken.
 * Until LEADERBOARD_URL is set, returns mock totals for the group's members.
 */
import type { AppSyncResolverEvent } from 'aws-lambda';
import { callerId, GameError, loadMembers, requireMember } from './shared/data';
import { buildLeaderboard, LeaderboardEntry, mockLeaderboard, parseLeaderboardPage, PartyLeaderboardEntry } from './shared/leaderboard';
import { signedGetJson } from './shared/signed-fetch';

const PAGE_SIZE = 100;
const MAX_PAGES = 20;

const unavailable = () => new GameError("The leaderboard isn't available right now. Try again in a moment.", 'LeaderboardUnavailable');

export const handler = async (event: AppSyncResolverEvent<{ groupId: string }>): Promise<LeaderboardEntry[]> => {
  const caller = callerId(event);
  const { groupId } = event.arguments;
  await requireMember(groupId, caller);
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
};
