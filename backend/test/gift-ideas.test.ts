import { describe, expect, it } from 'vitest';
import type { AssignmentItem, GroupItem } from '../lambda/shared/data';
import { gifteeFor, mockIdeas } from '../lambda/shared/gift-ideas';

const group = (status: GroupItem['status']) => ({ id: 'g-1', status, budget: 1000, currency: 'INR' }) as GroupItem;
const mine: AssignmentItem = { groupId: 'g-1', giverId: 'u-me', receiverId: 'u-giftee', receiverName: 'Asha' };

describe('gifteeFor', () => {
  it('returns the giftee once the group is revealed', () => {
    expect(gifteeFor(group('REVEALED'), mine)).toBe('u-giftee');
  });

  it('is locked before the kickoff, so nobody learns their match early', () => {
    for (const status of ['OPEN', 'DRAWN'] as const) {
      expect(() => gifteeFor(group(status), mine)).toThrow(expect.objectContaining({ name: 'NotRevealed' }));
    }
  });

  it('refuses a player with nobody to buy for', () => {
    expect(() => gifteeFor(group('REVEALED'), undefined)).toThrow(expect.objectContaining({ name: 'NoAssignment' }));
  });
});

describe('mockIdeas', () => {
  it('uses the given wishlist and budget, at most 5 ideas', () => {
    const ideas = mockIdeas(['books', 'socks', 'a', 'b', 'c', 'd'], 1000, 'INR');
    expect(ideas).toHaveLength(5);
    expect(ideas[0]).toContain('"books"');
    expect(ideas[0]).toContain('INR 800');
  });
});
