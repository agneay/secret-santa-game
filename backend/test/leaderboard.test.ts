import { App } from 'aws-cdk-lib';
import { describe, expect, it } from 'vitest';
import { readStageConfig } from '../lib/config';
import { buildLeaderboard, mockLeaderboard, parseLeaderboardPage } from '../lambda/shared/leaderboard';

const members = [
  { groupId: 'g-1', userId: 'u-a', displayName: 'Asha' },
  { groupId: 'g-1', userId: 'u-b', displayName: 'Ben' },
  { groupId: 'g-1', userId: 'u-c', displayName: 'Chetan' },
];

describe('parseLeaderboardPage', () => {
  it('accepts the contract shape, with or without nextToken', () => {
    const page = parseLeaderboardPage({ groupId: 'g-1', entries: [{ userId: 'u-a', score: 120.7, badges: ['fast-unwrapper', 3] }], nextToken: 'abc' }, 'g-1');
    expect(page).toEqual({ entries: [{ userId: 'u-a', score: 120, badges: ['fast-unwrapper'] }], nextToken: 'abc' });
    expect(parseLeaderboardPage({ groupId: 'g-1', entries: [] }, 'g-1')).toEqual({ entries: [] });
  });

  it('rejects another group, a bad entry or a bad cursor', () => {
    expect(parseLeaderboardPage({ groupId: 'g-2', entries: [] }, 'g-1')).toBeUndefined();
    expect(parseLeaderboardPage({ groupId: 'g-1', entries: [{ userId: 'u-a', score: 'x' }] }, 'g-1')).toBeUndefined();
    expect(parseLeaderboardPage({ groupId: 'g-1', entries: [{ score: 1 }] }, 'g-1')).toBeUndefined();
    expect(parseLeaderboardPage({ groupId: 'g-1', entries: [], nextToken: 5 }, 'g-1')).toBeUndefined();
    expect(parseLeaderboardPage(null, 'g-1')).toBeUndefined();
  });
});

describe('buildLeaderboard', () => {
  it('adds names, sorts by score then userId, and names former members by their ID', () => {
    const out = buildLeaderboard(
      [
        { userId: 'u-b', score: 50, badges: [] },
        { userId: 'u-gone', score: 90, badges: ['streak'] },
        { userId: 'u-a', score: 50, badges: [] },
      ],
      members,
    );
    expect(out.map((e) => `${e.displayName}:${e.score}`)).toEqual(['u-gone:90', 'Asha:50', 'Ben:50']);
  });

  it('merges a player who appears on two pages instead of listing them twice', () => {
    const out = buildLeaderboard([{ userId: 'u-a', score: 10, badges: ['x'] }, { userId: 'u-a', score: 30, badges: ['y'] }], members);
    expect(out).toEqual([{ userId: 'u-a', displayName: 'Asha', score: 30, badges: ['x', 'y'] }]);
  });

  it('is empty before the first finished round', () => {
    expect(buildLeaderboard([], members)).toEqual([]);
  });
});

describe('mockLeaderboard', () => {
  it('lists every member, sorted, and is stable between calls', () => {
    const a = mockLeaderboard(members);
    expect(a).toHaveLength(3);
    expect(a).toEqual(mockLeaderboard(members));
    for (let i = 1; i < a.length; i++) expect(a[i - 1].score).toBeGreaterThanOrEqual(a[i].score);
  });
});

describe('leaderboard config', () => {
  it('reads the Region from leaderboardUrl and accepts the URL with or without /leaderboard', () => {
    const app = new App({ context: { leaderboardUrl: 'https://abc.lambda-url.ap-south-1.on.aws/leaderboard', partyAccountId: '670163018229' } });
    const c = readStageConfig(app);
    expect(c.leaderboardUrl).toBe('https://abc.lambda-url.ap-south-1.on.aws');
    expect(c.leaderboardRegion).toBe('ap-south-1');
  });

  it('needs partyAccountId with leaderboardUrl', () => {
    expect(() => readStageConfig(new App({ context: { leaderboardUrl: 'https://abc.lambda-url.ap-south-1.on.aws' } }))).toThrow(/partyAccountId/);
  });
});
