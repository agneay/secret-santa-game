/**
 * Pure logic for the reveal tick: which groups are due, and the execution name that makes
 * a second start for the same reveal time impossible. No AWS calls, so it unit-tests.
 */

/** Don't fire reveals that were due long ago (for example a test group left DRAWN for days). */
export const MAX_LATE_MS = 2 * 24 * 60 * 60 * 1000;

export interface GroupRow {
  id?: unknown;
  status?: unknown;
  revealAt?: unknown;
}

export interface DueGroup {
  groupId: string;
  revealAtMs: number;
}

const ID_RE = /^[A-Za-z0-9:_-]{1,64}$/;

/** DRAWN groups whose revealAt has arrived, and is no more than MAX_LATE_MS in the past. */
export function dueGroups(rows: GroupRow[], nowMs: number): DueGroup[] {
  const due: DueGroup[] = [];
  for (const row of rows) {
    if (row.status !== 'DRAWN' || typeof row.id !== 'string' || !ID_RE.test(row.id)) continue;
    if (typeof row.revealAt !== 'string') continue;
    const revealAtMs = Date.parse(row.revealAt);
    if (!Number.isFinite(revealAtMs) || revealAtMs > nowMs || nowMs - revealAtMs > MAX_LATE_MS) continue;
    due.push({ groupId: row.id, revealAtMs });
  }
  return due;
}

/**
 * Step Functions execution names are unique per state machine (for 90 days), so naming the run
 * after the group and its reveal time means the tick can't start the same reveal twice.
 * A new revealAt gives a new name, so a rescheduled group still reveals.
 * Allowed characters: letters, digits, '-' and '_'; at most 80.
 */
export function executionName(groupId: string, revealAtMs: number): string {
  const safeId = groupId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
  return `${safeId}-${Math.floor(revealAtMs / 1000)}`;
}
