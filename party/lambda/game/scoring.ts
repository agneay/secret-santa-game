import type { LeaderboardEntry, PlayerItem } from '../shared/types';

/**
 * PROPOSED badge configuration (pending formal team sign-off).
 * Only "fast-unwrapper" appears in docs/integration-contracts.md; thresholds below
 * are configurable and deterministic.
 */
export interface BadgeConfig {
  /** Award "fast-unwrapper" to top scorer(s) with score > 0. */
  fastUnwrapperOnWin: boolean;
  /** Award "speed-demon" when score >= threshold (null disables). */
  speedDemonThreshold: number | null;
  /** Award "participant" when score >= threshold (null disables). */
  participantMinScore: number | null;
}

export const DEFAULT_BADGE_CONFIG: BadgeConfig = {
  fastUnwrapperOnWin: true,
  speedDemonThreshold: 600,
  participantMinScore: 1,
};

export function sortLeaderboardEntries<T extends LeaderboardEntry>(entries: T[]): T[] {
  return [...entries].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.userId.localeCompare(b.userId);
  });
}

export interface RankedPartyResult {
  entries: LeaderboardEntry[];
  winner: string | null;
  tiedWinners: string[];
  topScore: number;
}

export function calculatePartyResults(
  players: PlayerItem[],
  badgeConfig: BadgeConfig = DEFAULT_BADGE_CONFIG,
): RankedPartyResult {
  const normalized = players.map((p) => ({
    userId: p.userId,
    score: typeof p.score === 'number' && Number.isFinite(p.score) && p.score > 0 ? Math.floor(p.score) : 0,
  }));

  const sortedScores = [...normalized].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.userId.localeCompare(b.userId);
  });

  const topScore = sortedScores.length > 0 ? sortedScores[0].score : 0;
  const tiedWinners = topScore > 0 ? sortedScores.filter((p) => p.score === topScore).map((p) => p.userId) : [];
  const winner = tiedWinners.length > 0 ? tiedWinners[0] : null;

  const entries: LeaderboardEntry[] = sortedScores.map((p) => {
    const badges = new Set<string>();
    if (badgeConfig.fastUnwrapperOnWin && topScore > 0 && p.score === topScore) {
      badges.add('fast-unwrapper');
    }
    if (badgeConfig.speedDemonThreshold !== null && p.score >= badgeConfig.speedDemonThreshold) {
      badges.add('speed-demon');
    }
    if (badgeConfig.participantMinScore !== null && p.score >= badgeConfig.participantMinScore) {
      badges.add('participant');
    }
    return {
      userId: p.userId,
      score: p.score,
      badges: [...badges].sort(),
    };
  });

  return { entries, winner, tiedWinners, topScore };
}
