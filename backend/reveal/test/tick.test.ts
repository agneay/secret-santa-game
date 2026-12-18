import { describe, expect, it } from 'vitest';
import { dueGroups, executionName, MAX_LATE_MS } from '../lambda/shared/tick';

const now = Date.parse('2026-12-24T20:00:00Z');

describe('dueGroups', () => {
  it('picks DRAWN groups whose revealAt has arrived', () => {
    const rows = [
      { id: 'g-due', status: 'DRAWN', revealAt: '2026-12-24T19:59:00Z' },
      { id: 'g-now', status: 'DRAWN', revealAt: '2026-12-24T20:00:00Z' },
      { id: 'g-later', status: 'DRAWN', revealAt: '2026-12-24T20:01:00Z' },
      { id: 'g-open', status: 'OPEN', revealAt: '2026-12-24T19:00:00Z' },
      { id: 'g-done', status: 'REVEALED', revealAt: '2026-12-24T19:00:00Z' },
      { id: 'g-none', status: 'DRAWN' },
    ];
    expect(dueGroups(rows, now).map((g) => g.groupId)).toEqual(['g-due', 'g-now']);
  });

  it('skips reveals that were due too long ago, and junk rows', () => {
    const old = new Date(now - MAX_LATE_MS - 60_000).toISOString();
    expect(dueGroups([{ id: 'g-old', status: 'DRAWN', revealAt: old }], now)).toEqual([]);
    expect(dueGroups([{ id: 'g-bad', status: 'DRAWN', revealAt: 'not a date' }], now)).toEqual([]);
    expect(dueGroups([{ id: '../x', status: 'DRAWN', revealAt: '2026-12-24T19:00:00Z' }], now)).toEqual([]);
  });
});

describe('executionName', () => {
  it('is the same for the same group and time, so a repeat start is refused', () => {
    const t = Date.parse('2026-12-24T20:00:00Z');
    expect(executionName('9d3612bd-0201-42c8-81d4-bbb56bf46f0c', t)).toBe(executionName('9d3612bd-0201-42c8-81d4-bbb56bf46f0c', t));
  });
  it('changes when the reveal is rescheduled', () => {
    expect(executionName('g-1', now)).not.toBe(executionName('g-1', now + 3600_000));
  });
  it('uses only allowed characters and fits in 80', () => {
    const name = executionName('a:b'.padEnd(64, 'x'), now);
    expect(name).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(name.length).toBeLessThanOrEqual(80);
  });
});
