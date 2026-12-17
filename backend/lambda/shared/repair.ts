/**
 * Repairing the draw after someone drops out, as a pure function.
 *
 * When X leaves, X's giver G has nobody to give to and X's receiver R has nobody giving
 * to them. The ideal fix is G -> R, which changes one assignment. If that pair isn't
 * allowed, we look for the shortest chain of changes that works: G takes someone else's
 * receiver, that giver takes R (two changes), and so on. A breadth-first search over
 * alternating paths finds the shortest such chain, so as few people as possible are
 * affected. Nobody else's assignment changes.
 */
import { Assignment, blockedError, Describe, DrawError, Pair, Rng, Rules, shuffle } from './draw';

export interface RepairResult {
  assignment: Assignment;
  /** Givers whose receiver changed. Only they need to be told. */
  changedGivers: string[];
}

export function repairAfterDropout(
  current: Assignment,
  leaver: string,
  offLimits: readonly Pair[],
  rng: Rng = Math.random,
  describe: Describe = (id) => id,
): RepairResult {
  const leaverReceiver = current.get(leaver);
  if (leaverReceiver === undefined) {
    throw new DrawError(`${describe(leaver)} isn't in this draw`);
  }
  const leaverGiver = [...current].find(([, r]) => r === leaver)?.[0];
  if (leaverGiver === undefined) {
    throw new DrawError('The draw is inconsistent: nobody gives to the player who is leaving');
  }

  const remaining = [...current.keys()].filter((p) => p !== leaver);
  if (remaining.length < 2) {
    throw new DrawError('Too few players would be left for a draw');
  }

  const rules = new Rules(offLimits);
  // Everyone keeps their assignment except the leaver's giver, who is now free.
  const next: Assignment = new Map([...current].filter(([g, r]) => g !== leaver && r !== leaver));
  const giverOf = new Map<string, string>();
  for (const [g, r] of next) giverOf.set(r, g);

  // Breadth-first search for the shortest augmenting path from the free giver to the
  // free receiver (the leaver's receiver is the only receiver nobody gives to).
  const reachedFrom = new Map<string, string>(); // receiver -> giver that reached it
  const visitedGivers = new Set([leaverGiver]);
  const queue = [leaverGiver];
  let freeReceiver: string | undefined;

  search: while (queue.length > 0) {
    const giver = queue.shift() as string;
    for (const receiver of shuffle(remaining, rng)) {
      if (reachedFrom.has(receiver) || !rules.allowed(giver, receiver)) continue;
      reachedFrom.set(receiver, giver);
      const owner = giverOf.get(receiver);
      if (owner === undefined) {
        freeReceiver = receiver;
        break search;
      }
      if (!visitedGivers.has(owner)) {
        visitedGivers.add(owner);
        queue.push(owner);
      }
    }
  }

  if (freeReceiver === undefined) {
    throw blockedError(remaining, rules, next, describe, leaverGiver);
  }

  // Walk the path back, giving each giver on it the next receiver along.
  const changedGivers: string[] = [];
  let receiver: string | undefined = freeReceiver;
  while (receiver !== undefined) {
    const giver = reachedFrom.get(receiver) as string;
    const previous = next.get(giver);
    next.set(giver, receiver);
    changedGivers.push(giver);
    if (giver === leaverGiver) break;
    receiver = previous;
  }

  return { assignment: next, changedGivers };
}
