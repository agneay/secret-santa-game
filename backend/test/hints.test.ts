import { describe, expect, it } from 'vitest';
import { unlockLevel, unlockWishes } from '../lambda/shared/hints';

const wishes = ['Board games', 'Filter coffee', 'Warm socks', 'A novel'];

describe('unlockLevel', () => {
  it('starts everyone at the kickoff level', () => {
    expect(unlockLevel(undefined)).toBe('KICKOFF');
    expect(unlockLevel({ score: 0, badges: [] })).toBe('KICKOFF');
  });
  it('gives PLAYED for any score or the participant badge', () => {
    expect(unlockLevel({ score: 12, badges: [] })).toBe('PLAYED');
    expect(unlockLevel({ score: 0, badges: ['participant'] })).toBe('PLAYED');
  });
  it('gives FASTEST to a round winner, whatever the score', () => {
    expect(unlockLevel({ score: 3, badges: ['participant', 'fast-unwrapper'] })).toBe('FASTEST');
  });
});

describe('unlockWishes', () => {
  it('shows 1, 2 or all wishes in the giftee\'s own order', () => {
    expect(unlockWishes(wishes, 'KICKOFF')).toEqual({ items: ['Board games'], lockedCount: 3, unlockedBy: 'KICKOFF' });
    expect(unlockWishes(wishes, 'PLAYED')).toEqual({ items: ['Board games', 'Filter coffee'], lockedCount: 2, unlockedBy: 'PLAYED' });
    expect(unlockWishes(wishes, 'FASTEST')).toEqual({ items: wishes, lockedCount: 0, unlockedBy: 'FASTEST' });
  });
  it('never reports negative locked wishes on short lists', () => {
    expect(unlockWishes(['Only one'], 'PLAYED')).toEqual({ items: ['Only one'], lockedCount: 0, unlockedBy: 'PLAYED' });
    expect(unlockWishes([], 'KICKOFF')).toEqual({ items: [], lockedCount: 0, unlockedBy: 'KICKOFF' });
  });
});
