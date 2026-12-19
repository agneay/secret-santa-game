/**
 * "Race to unlock your giftee's wishes": how much of the giftee's wishlist a Santa can see,
 * from the Santa's own party results. Pure, so it unit-tests.
 *
 *   KICKOFF  1 wish   everyone, from the kickoff (nobody buys blind)
 *   PLAYED   2 wishes played at least one round (any score, or the participant badge)
 *   FASTEST  all      won a round (the fast-unwrapper badge)
 */
import type { LeaderboardEntry } from './leaderboard';

export type UnlockLevel = 'KICKOFF' | 'PLAYED' | 'FASTEST';

export interface UnlockedWishes {
  items: string[];
  lockedCount: number;
  unlockedBy: UnlockLevel;
}

/** What the pipeline and giftIdeas send the leaderboard function, after their own checks. */
export interface UnlockedWishesRequest {
  action: 'unlockedWishes';
  groupId: string;
  santaId: string;
  gifteeId: string;
}

/** The GraphQL GifteeWishlist type. */
export interface GifteeWishlist extends UnlockedWishes {
  userId: string;
  groupId: string;
  updatedAt: string;
}

export function unlockLevel(entry: Pick<LeaderboardEntry, 'score' | 'badges'> | undefined): UnlockLevel {
  if (!entry) return 'KICKOFF';
  if (entry.badges.includes('fast-unwrapper')) return 'FASTEST';
  if (entry.score > 0 || entry.badges.includes('participant')) return 'PLAYED';
  return 'KICKOFF';
}

/** The first wishes in the giftee's own order; the rest stay locked. */
export function unlockWishes(wishlist: string[], level: UnlockLevel): UnlockedWishes {
  const count = level === 'FASTEST' ? wishlist.length : Math.min(wishlist.length, level === 'PLAYED' ? 2 : 1);
  return { items: wishlist.slice(0, count), lockedCount: wishlist.length - count, unlockedBy: level };
}
