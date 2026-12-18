/**
 * The Secret Santa draw, as pure functions with no AWS calls, so it is easy to test.
 *
 * A valid draw gives every player exactly one receiver and exactly one giver, with
 * nobody drawing themselves and no off-limits pair (in either direction).
 * We prefer a single gift chain through everyone. If none exists, any valid draw
 * (several smaller loops) is fine. If no valid draw exists, the error names the
 * players who are boxed in, so the organiser knows which rule to relax.
 */

export interface Pair {
  a: string;
  b: string;
}

/** giver -> receiver */
export type Assignment = Map<string, string>;

/** Returns a number in [0, 1). Pass a seeded one in tests. */
export type Rng = () => number;

/** Turns a player ID into a name for error messages. */
export type Describe = (playerId: string) => string;

export class DrawError extends Error {
  constructor(
    message: string,
    /** The players behind the problem, so a client can highlight them. */
    readonly blockingPlayers: string[] = [],
  ) {
    super(message);
    this.name = 'DrawError';
  }
}

const pairKey = (x: string, y: string): string => (x < y ? `${x}\u0000${y}` : `${y}\u0000${x}`);

export class Rules {
  private readonly off: Set<string>;

  constructor(offLimits: readonly Pair[]) {
    this.off = new Set(offLimits.map((p) => pairKey(p.a, p.b)));
  }

  allowed(giver: string, receiver: string): boolean {
    return giver !== receiver && !this.off.has(pairKey(giver, receiver));
  }
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Upper bound on search steps for the single chain, so a hard group can't hang the Lambda. */
const SINGLE_CHAIN_STEP_BUDGET = 200_000;
export const MAX_PLAYERS = 50;

export interface DrawResult {
  assignment: Assignment;
  /** True when the draw is one chain through everyone. */
  singleChain: boolean;
}

export function drawAssignments(
  players: readonly string[],
  offLimits: readonly Pair[],
  rng: Rng = Math.random,
  describe: Describe = (id) => id,
): DrawResult {
  if (new Set(players).size !== players.length) {
    throw new DrawError('The player list has duplicates');
  }
  if (players.length < 3) {
    throw new DrawError('A draw needs at least 3 players');
  }
  if (players.length > MAX_PLAYERS) {
    throw new DrawError(`A draw supports at most ${MAX_PLAYERS} players`);
  }

  const rules = new Rules(offLimits);

  const chain = findSingleChain(players, rules, rng);
  if (chain) {
    return { assignment: chain, singleChain: true };
  }

  const matching = maxMatching(players, rules, rng);
  if (matching.size < players.length) {
    throw blockedError(players, rules, matching, describe);
  }
  return { assignment: matching, singleChain: false };
}

/**
 * Randomized backtracking for one cycle through every player (a Hamiltonian cycle).
 * Tries the most constrained next player first, which finds a chain fast in practice.
 */
function findSingleChain(players: readonly string[], rules: Rules, rng: Rng): Assignment | null {
  const order = shuffle(players, rng);
  const start = order[0];
  const n = order.length;
  const path = [start];
  const used = new Set([start]);
  let steps = 0;

  const onwardOptions = (p: string): number =>
    order.reduce((count, q) => (!used.has(q) && rules.allowed(p, q) ? count + 1 : count), 0);

  const extend = (current: string): boolean => {
    steps += 1;
    if (steps > SINGLE_CHAIN_STEP_BUDGET) return false;
    if (path.length === n) return rules.allowed(current, start);

    const candidates = shuffle(
      order.filter((p) => !used.has(p) && rules.allowed(current, p)),
      rng,
    );
    // Stable sort keeps the random order among equally constrained candidates.
    const ranked = candidates
      .map((p) => ({ p, options: onwardOptions(p) }))
      .sort((x, y) => x.options - y.options)
      .map((x) => x.p);

    for (const next of ranked) {
      used.add(next);
      path.push(next);
      if (extend(next)) return true;
      path.pop();
      used.delete(next);
      if (steps > SINGLE_CHAIN_STEP_BUDGET) return false;
    }
    return false;
  };

  if (!extend(start)) return null;
  return new Map(path.map((giver, i) => [giver, path[(i + 1) % n]]));
}

/** Kuhn's augmenting-path matching of givers to receivers (both are the players). */
function maxMatching(players: readonly string[], rules: Rules, rng: Rng): Assignment {
  const receiverOf: Assignment = new Map();
  const giverOf = new Map<string, string>();

  for (const giver of shuffle(players, rng)) {
    const seen = new Set<string>();
    const tryAssign = (x: string): boolean => {
      for (const r of shuffle(players, rng)) {
        if (seen.has(r) || !rules.allowed(x, r)) continue;
        seen.add(r);
        const owner = giverOf.get(r);
        if (owner === undefined || tryAssign(owner)) {
          receiverOf.set(x, r);
          giverOf.set(r, x);
          return true;
        }
      }
      return false;
    };
    tryAssign(giver);
  }
  return receiverOf;
}

/**
 * Explains why no valid draw exists. Starting from a player the best matching couldn't
 * place, collect every player reachable by alternating paths. Those players, between
 * them, are allowed to give to fewer people than there are of them (Hall's theorem).
 */
export function blockedError(
  players: readonly string[],
  rules: Rules,
  receiverOf: Assignment,
  describe: Describe,
  unmatchedGiver?: string,
): DrawError {
  const giverOf = new Map<string, string>();
  for (const [g, r] of receiverOf) giverOf.set(r, g);

  const start = unmatchedGiver ?? players.find((p) => !receiverOf.has(p));
  if (start === undefined) {
    return new DrawError('No valid draw exists');
  }

  const givers = new Set([start]);
  const receivers = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const x = queue.shift() as string;
    for (const r of players) {
      if (!rules.allowed(x, r) || receivers.has(r)) continue;
      receivers.add(r);
      const owner = giverOf.get(r);
      if (owner !== undefined && !givers.has(owner)) {
        givers.add(owner);
        queue.push(owner);
      }
    }
  }

  const names = (ids: Iterable<string>): string => [...ids].map(describe).sort().join(', ');
  const people = (n: number): string => (n === 1 ? '1 person' : `${n} people`);
  const blocking = [...givers];
  if (receivers.size === 0) {
    return new DrawError(
      `No valid draw: ${describe(start)} isn't allowed to give to anyone. Remove one of their off-limits pairs.`,
      blocking,
    );
  }
  return new DrawError(
    `No valid draw: ${names(givers)} (${people(givers.size)}) are only allowed to give to ` +
      `${names(receivers)} (${people(receivers.size)}) between them. ` +
      'Remove an off-limits pair involving one of them.',
    blocking,
  );
}

/** Checks that an assignment is a valid draw over exactly these players. Used by tests and as a last guard. */
export function isValidDraw(assignment: Assignment, players: readonly string[], offLimits: readonly Pair[]): boolean {
  const rules = new Rules(offLimits);
  const playerSet = new Set(players);
  if (assignment.size !== playerSet.size) return false;
  const receivers = new Set<string>();
  for (const [giver, receiver] of assignment) {
    if (!playerSet.has(giver) || !playerSet.has(receiver)) return false;
    if (!rules.allowed(giver, receiver)) return false;
    if (receivers.has(receiver)) return false;
    receivers.add(receiver);
  }
  return receivers.size === playerSet.size;
}
