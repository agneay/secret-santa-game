import { describe, expect, it } from 'vitest';
import { drawAssignments, isValidDraw } from '../lambda/shared/draw';
import { secureRng } from '../lambda/shared/data';

describe('secureRng', () => {
  it('returns numbers in [0, 1) without throwing', () => {
    for (let i = 0; i < 10_000; i++) {
      const x = secureRng();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });

  it('drives a real draw (the generator the Lambda uses)', () => {
    const players = ['a', 'b', 'c', 'd', 'e', 'f'];
    const { assignment } = drawAssignments(players, [{ a: 'a', b: 'b' }], secureRng);
    expect(isValidDraw(assignment, players, [{ a: 'a', b: 'b' }])).toBe(true);
  });
});
