import { describe, expect, it } from 'vitest';
import { Assignment, DrawError, drawAssignments, isValidDraw, Pair } from '../lambda/shared/draw';
import { repairAfterDropout } from '../lambda/shared/repair';

/** Small seeded random number generator (mulberry32), so failures can be replayed. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const players = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i + 1}`);

function isSingleChain(assignment: Assignment): boolean {
  const start = assignment.keys().next().value as string;
  let current = start;
  for (let i = 0; i < assignment.size; i++) {
    current = assignment.get(current) as string;
    if (current === start) return i === assignment.size - 1;
  }
  return false;
}

describe('drawAssignments', () => {
  it('draws 3 players as one chain', () => {
    const ps = players(3);
    for (let seed = 1; seed <= 20; seed++) {
      const { assignment, singleChain } = drawAssignments(ps, [], seeded(seed));
      expect(isValidDraw(assignment, ps, [])).toBe(true);
      expect(singleChain).toBe(true);
      expect(isSingleChain(assignment)).toBe(true);
    }
  });

  it('draws 10 players with 5 off-limits pairs, respecting every pair', () => {
    const ps = players(10);
    const off: Pair[] = [
      { a: 'p1', b: 'p2' },
      { a: 'p3', b: 'p4' },
      { a: 'p5', b: 'p6' },
      { a: 'p7', b: 'p8' },
      { a: 'p9', b: 'p10' },
    ];
    for (let seed = 1; seed <= 50; seed++) {
      const { assignment, singleChain } = drawAssignments(ps, off, seeded(seed));
      expect(isValidDraw(assignment, ps, off)).toBe(true);
      expect(singleChain).toBe(true);
      for (const { a, b } of off) {
        expect(assignment.get(a)).not.toBe(b);
        expect(assignment.get(b)).not.toBe(a);
      }
    }
  });

  it('varies the draw between runs', () => {
    const ps = players(8);
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const { assignment } = drawAssignments(ps, [], seeded(seed));
      seen.add(JSON.stringify([...assignment].sort()));
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  it('falls back to several loops when a single chain is impossible', () => {
    // p1..p4 may only give within {p1,p2} and {p3,p4}: two loops of two, never one chain.
    const ps = players(4);
    const off: Pair[] = [
      { a: 'p1', b: 'p3' },
      { a: 'p1', b: 'p4' },
      { a: 'p2', b: 'p3' },
      { a: 'p2', b: 'p4' },
    ];
    const { assignment, singleChain } = drawAssignments(ps, off, seeded(7));
    expect(singleChain).toBe(false);
    expect(isValidDraw(assignment, ps, off)).toBe(true);
  });

  it('names the player who cannot give to anyone', () => {
    const off: Pair[] = [
      { a: 'p1', b: 'p2' },
      { a: 'p1', b: 'p3' },
    ];
    const names = new Map([
      ['p1', 'Asha'],
      ['p2', 'Ben'],
      ['p3', 'Chetan'],
    ]);
    expect(() => drawAssignments(players(3), off, seeded(1), (id) => names.get(id) ?? id)).toThrowError(
      /Asha isn't allowed to give to anyone/,
    );
  });

  it('reports Hall violations precisely', () => {
    // p1, p2, p3 may only give to p4 (everyone else is off-limits for them).
    const ps = players(5);
    const off: Pair[] = [];
    for (const g of ['p1', 'p2', 'p3']) {
      for (const r of ['p1', 'p2', 'p3', 'p5']) if (g !== r) off.push({ a: g, b: r });
    }
    // Deduplicate symmetric pairs.
    const unique = [...new Map(off.map((p) => [[p.a, p.b].sort().join('|'), p])).values()];
    try {
      drawAssignments(ps, unique, seeded(5));
      expect.unreachable('the draw should be impossible');
    } catch (e) {
      expect(e).toBeInstanceOf(DrawError);
      const err = e as DrawError;
      expect(err.message).toMatch(/p1, p2 \(2 people\) are only allowed to give to p4 \(1 person\)|p\d, p\d \(2 people\) are only allowed to give to p4 \(1 person\)/);
      expect(err.blockingPlayers.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('rejects groups that are too small', () => {
    expect(() => drawAssignments(players(2), [])).toThrowError(/at least 3/);
  });

  it('handles 50 players quickly', () => {
    const ps = players(50);
    const off: Pair[] = ps.slice(0, 25).map((p, i) => ({ a: p, b: ps[25 + i] }));
    const started = Date.now();
    const { assignment } = drawAssignments(ps, off, seeded(11));
    expect(isValidDraw(assignment, ps, off)).toBe(true);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('repairAfterDropout', () => {
  const chain = (ids: string[]): Assignment => new Map(ids.map((g, i) => [g, ids[(i + 1) % ids.length]]));

  it('re-links the giver to the receiver when that pair is allowed (1 change)', () => {
    const before = chain(['p1', 'p2', 'p3', 'p4', 'p5']);
    const { assignment, changedGivers } = repairAfterDropout(before, 'p3', [], seeded(1));
    expect(changedGivers).toEqual(['p2']);
    expect(assignment.get('p2')).toBe('p4');
    expect(isValidDraw(assignment, ['p1', 'p2', 'p4', 'p5'], [])).toBe(true);
    for (const g of ['p1', 'p4', 'p5']) expect(assignment.get(g)).toBe(before.get(g));
  });

  it('makes the smallest swap when the direct link is off-limits (2 changes)', () => {
    const before = chain(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    const off: Pair[] = [{ a: 'p2', b: 'p4' }];
    for (let seed = 1; seed <= 20; seed++) {
      const { assignment, changedGivers } = repairAfterDropout(before, 'p3', off, seeded(seed));
      const left = ['p1', 'p2', 'p4', 'p5', 'p6'];
      expect(isValidDraw(assignment, left, off)).toBe(true);
      expect(changedGivers).toHaveLength(2);
      expect(changedGivers).toContain('p2');
      const unchanged = left.filter((g) => !changedGivers.includes(g));
      for (const g of unchanged) expect(assignment.get(g)).toBe(before.get(g));
    }
  });

  it('repairs a loop of two after one of them leaves', () => {
    // p1 <-> p2 and p3 -> p4 -> p5 -> p3. p2 leaves, so p1 has nobody and nobody gives to p1.
    const before: Assignment = new Map([
      ['p1', 'p2'],
      ['p2', 'p1'],
      ['p3', 'p4'],
      ['p4', 'p5'],
      ['p5', 'p3'],
    ]);
    const { assignment, changedGivers } = repairAfterDropout(before, 'p2', [], seeded(2));
    expect(isValidDraw(assignment, ['p1', 'p3', 'p4', 'p5'], [])).toBe(true);
    expect(changedGivers).toHaveLength(2);
  });

  it('fails with a clear error when no repair exists', () => {
    // p1 -> p2 -> p3 -> p1. p2 leaves; p1 -> p3 is off-limits and there's nobody to swap with.
    const before = chain(['p1', 'p2', 'p3']);
    expect(() => repairAfterDropout(before, 'p2', [{ a: 'p1', b: 'p3' }], seeded(1))).toThrowError(DrawError);
  });

  it('never changes more than the repair needs, across random groups', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const ps = players(12);
      const rng = seeded(seed);
      const off: Pair[] = [
        { a: 'p1', b: 'p5' },
        { a: 'p2', b: 'p6' },
        { a: 'p3', b: 'p7' },
      ];
      const { assignment: before } = drawAssignments(ps, off, rng);
      const leaver = ps[seed % ps.length];
      const { assignment, changedGivers } = repairAfterDropout(before, leaver, off, rng);
      const left = ps.filter((p) => p !== leaver);
      expect(isValidDraw(assignment, left, off)).toBe(true);
      for (const g of left) {
        if (!changedGivers.includes(g)) expect(assignment.get(g)).toBe(before.get(g));
      }
    }
  });
});
