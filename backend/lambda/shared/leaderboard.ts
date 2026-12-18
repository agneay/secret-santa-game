/**
 * Pure helpers for the leaderboard query (contract §1 "Leaderboard"): checking account C's
 * GET /leaderboard pages and turning them into LeaderboardEntry rows. No AWS calls, so they unit-test.
 */
import type { MemberItem } from './data';

export interface LeaderboardEntry {
  userId: string;
  displayName: string;
  score: number;
  badges: string[];
}

/** One raw entry from account C. */
export interface PartyLeaderboardEntry {
  userId: string;
  score: number;
  badges: string[];
}

export interface PartyLeaderboardPage {
  entries: PartyLeaderboardEntry[];
  nextToken?: string;
}

/** Checks one page from GET /leaderboard. Returns undefined if it doesn't have the contract's shape. */
export function parseLeaderboardPage(body: unknown, groupId: string): PartyLeaderboardPage | undefined {
  const b = body as { groupId?: unknown; entries?: unknown; nextToken?: unknown } | null;
  if (!b || typeof b !== 'object' || b.groupId !== groupId || !Array.isArray(b.entries)) return undefined;
  const entries: PartyLeaderboardEntry[] = [];
  for (const raw of b.entries) {
    const e = raw as { userId?: unknown; score?: unknown; badges?: unknown } | null;
    if (!e || typeof e.userId !== 'string' || !e.userId || typeof e.score !== 'number' || !Number.isFinite(e.score)) {
      return undefined;
    }
    const badges = Array.isArray(e.badges) ? e.badges.filter((x): x is string => typeof x === 'string') : [];
    entries.push({ userId: e.userId, score: Math.floor(e.score), badges });
  }
  if (b.nextToken !== undefined && (typeof b.nextToken !== 'string' || !b.nextToken)) return undefined;
  return { entries, ...(b.nextToken ? { nextToken: b.nextToken as string } : {}) };
}

/**
 * Adds display names from the group's members (a former member shows their userId), merges any
 * duplicate userIds across pages, and sorts by score (highest first), then userId.
 */
export function buildLeaderboard(entries: PartyLeaderboardEntry[], members: MemberItem[]): LeaderboardEntry[] {
  const names = new Map(members.map((m) => [m.userId, m.displayName]));
  const byUser = new Map<string, PartyLeaderboardEntry>();
  for (const e of entries) {
    const seen = byUser.get(e.userId);
    byUser.set(e.userId, seen ? { userId: e.userId, score: Math.max(seen.score, e.score), badges: [...new Set([...seen.badges, ...e.badges])] } : e);
  }
  return [...byUser.values()]
    .map((e) => ({ userId: e.userId, displayName: names.get(e.userId) ?? e.userId, score: e.score, badges: e.badges }))
    .sort((a, b) => b.score - a.score || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

/** Sandbox stand-in until LEADERBOARD_URL is set: every member, with made-up but stable scores. */
export function mockLeaderboard(members: MemberItem[]): LeaderboardEntry[] {
  const fake = members.map((m) => {
    let h = 0;
    for (const ch of m.userId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return { userId: m.userId, score: (h % 20) * 10, badges: h % 3 === 0 ? ['fast-unwrapper'] : [] };
  });
  return buildLeaderboard(fake, members);
}
