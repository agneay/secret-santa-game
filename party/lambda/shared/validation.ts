export const ID_RE = /^[A-Za-z0-9:_-]{1,64}$/;
export const MAX_WS_PAYLOAD_BYTES = 1024; // 1 KB message check per docs/party-architecture.md
export const MAX_PARTY_PLAYERS = 12;
export const MAX_TAPS_PER_MESSAGE = 6;
export const MAX_TAPS_PER_SECOND = 24;
export const MAX_RAW_TAPS_INPUT = 1000;
export const MAX_ROUND_DURATION_SECONDS = 60;

export class ValidationError extends Error {
  readonly code: string;

  constructor(message: string, code = 'VALIDATION_ERROR') {
    super(message);
    this.name = 'ValidationError';
    this.code = code;
  }
}

export function validateId(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) {
    throw new ValidationError(`${fieldName} is missing or has invalid characters`, 'INVALID_ID');
  }
  return value;
}

export function parseRoundNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new ValidationError('round must be a positive integer', 'INVALID_ROUND');
  }
  return value;
}

export function parseIsoTimestamp(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !value.trim() || !Number.isFinite(Date.parse(value))) {
    throw new ValidationError(`${fieldName} must be a valid ISO timestamp`, 'INVALID_TIMESTAMP');
  }
  return value;
}

export function isExpiredEpoch(expiresAt: unknown, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= nowSeconds;
}

function parseJsonObject(rawBody: string | null | undefined, maxBytes = MAX_WS_PAYLOAD_BYTES): Record<string, unknown> {
  if (typeof rawBody !== 'string' || !rawBody.trim()) {
    throw new ValidationError('Message body must be non-empty JSON', 'EMPTY_BODY');
  }
  if (Buffer.byteLength(rawBody, 'utf8') > maxBytes) {
    throw new ValidationError(`Message exceeds ${maxBytes} bytes`, 'MESSAGE_TOO_LARGE');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new ValidationError('Message body must be valid JSON', 'INVALID_JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError('Message body must be a JSON object', 'INVALID_MESSAGE');
  }
  return parsed as Record<string, unknown>;
}

export interface EchoRequestPayload {
  action: 'echo';
  message?: unknown;
}

export function parseEchoPayload(rawBody: string | null | undefined): EchoRequestPayload {
  const obj = parseJsonObject(rawBody);
  if (obj.action !== 'echo') {
    throw new ValidationError('Unsupported action; expected "echo"', 'UNSUPPORTED_ACTION');
  }
  return { action: 'echo', message: obj.message };
}

export function parseSyncPayload(rawBody: string | null | undefined): { action: 'sync' } {
  if (rawBody === undefined || rawBody === null || !rawBody.trim()) {
    return { action: 'sync' };
  }
  const obj = parseJsonObject(rawBody);
  if (obj.action !== 'sync') {
    throw new ValidationError('Unsupported action; expected "sync"', 'UNSUPPORTED_ACTION');
  }
  return { action: 'sync' };
}

export function parseStartPayload(rawBody: string | null | undefined): { action: 'start' } {
  const obj = parseJsonObject(rawBody);
  if (obj.action !== 'start') {
    throw new ValidationError('Unsupported action; expected "start"', 'UNSUPPORTED_ACTION');
  }
  return { action: 'start' };
}

export interface TapRequestPayload {
  action: 'tap';
  n: number;
  seq: number;
}

export function parseTapPayload(rawBody: string | null | undefined): TapRequestPayload {
  const obj = parseJsonObject(rawBody);
  if (obj.action !== 'tap') {
    throw new ValidationError('Unsupported action; expected "tap"', 'UNSUPPORTED_ACTION');
  }
  const n = obj.n;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAX_RAW_TAPS_INPUT) {
    throw new ValidationError('Tap count "n" must be a positive integer', 'INVALID_TAP');
  }
  const seq = obj.seq;
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) {
    throw new ValidationError('Sequence number "seq" must be a positive integer', 'INVALID_SEQ');
  }
  return { action: 'tap', n, seq };
}

export function capTapCount(n: number): number {
  return Math.min(n, MAX_TAPS_PER_MESSAGE);
}

export interface TapBucketDecision {
  accepted: number;
  nextTokens: number;
  maxAllowedScore: number;
}

/**
 * Enforces a continuous server-authoritative token bucket (capacity = MAX_TAPS_PER_MESSAGE = 6,
 * refill = 24 taps/sec) plus an elapsed round-window ceiling so rapid burst messages cannot
 * abuse a "minimum 1 tap per message" floor while jittery 250 ms Wi-Fi batches still succeed
 * whenever tokens remain in the bucket.
 */
export function consumeTapTokens(params: {
  requested: number;
  currentTokens: number | undefined;
  lastTapAtMs: number | undefined;
  nowMs: number;
  startsAtEpochMs: number;
  endsAtEpochMs: number;
  currentScore: number;
  maxTapsPerSecond?: number;
}): TapBucketDecision {
  const maxRate = params.maxTapsPerSecond ?? MAX_TAPS_PER_SECOND;
  const maxBurst = MAX_TAPS_PER_MESSAGE;

  let refilledTokens: number;
  if (typeof params.lastTapAtMs !== 'number' || !Number.isFinite(params.lastTapAtMs)) {
    refilledTokens = maxBurst;
  } else {
    const baseTokens =
      typeof params.currentTokens === 'number' && Number.isFinite(params.currentTokens)
        ? Math.max(0, Math.min(maxBurst, params.currentTokens))
        : 0;
    const elapsedMs = Math.max(0, params.nowMs - params.lastTapAtMs);
    refilledTokens = Math.min(maxBurst, baseTokens + (elapsedMs / 1000) * maxRate);
  }

  const bucketAllowance = Math.floor(refilledTokens);
  const clampedNowMs = Math.min(Math.max(params.nowMs, params.startsAtEpochMs), params.endsAtEpochMs);
  const roundWindowSeconds = Math.max(
    0,
    Math.min(MAX_ROUND_DURATION_SECONDS, (clampedNowMs - params.startsAtEpochMs) / 1000),
  );
  const maxAllowedScore = Math.min(
    MAX_ROUND_DURATION_SECONDS * maxRate,
    maxBurst + Math.floor(roundWindowSeconds * maxRate),
  );
  const safeScore = typeof params.currentScore === 'number' && Number.isFinite(params.currentScore)
    ? Math.max(0, Math.floor(params.currentScore))
    : 0;
  const remainingRoundAllowance = Math.max(0, maxAllowedScore - safeScore);

  const accepted = Math.min(capTapCount(params.requested), bucketAllowance, remainingRoundAllowance);
  const nextTokens = Number(Math.max(0, refilledTokens - accepted).toFixed(6));

  return { accepted, nextTokens, maxAllowedScore };
}

export interface CreatePartyRequest {
  groupId: string;
  playerIds: string[];
}

export function parseCreatePartyRequest(body: unknown): CreatePartyRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('Request body must be a JSON object', 'INVALID_BODY');
  }
  const b = body as Record<string, unknown>;
  const groupId = validateId(b.groupId, 'groupId');

  if (!Array.isArray(b.playerIds) || b.playerIds.length === 0) {
    throw new ValidationError('playerIds must be a non-empty array of user IDs', 'INVALID_PLAYERS');
  }
  if (b.playerIds.length > MAX_PARTY_PLAYERS) {
    throw new ValidationError(`A party supports at most ${MAX_PARTY_PLAYERS} players`, 'TOO_MANY_PLAYERS');
  }

  const seen = new Set<string>();
  const playerIds: string[] = [];
  for (const item of b.playerIds) {
    const userId = validateId(item, 'playerIds[]');
    if (seen.has(userId)) {
      throw new ValidationError(`Duplicate userId "${userId}" in playerIds`, 'DUPLICATE_PLAYER');
    }
    seen.add(userId);
    playerIds.push(userId);
  }
  return { groupId, playerIds };
}

export interface LeaderboardQuery {
  groupId: string;
  limit: number;
  offset: number;
}

export function parseLeaderboardQuery(params: Record<string, string | undefined> | null | undefined): LeaderboardQuery {
  const groupId = validateId(params?.groupId, 'groupId');
  let limit = 50;
  if (params?.limit !== undefined && params.limit !== '') {
    const parsedLimit = Number(params.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      throw new ValidationError('limit must be an integer between 1 and 100', 'INVALID_LIMIT');
    }
    limit = parsedLimit;
  }

  let offset = 0;
  if (params?.nextToken !== undefined && params.nextToken !== '') {
    try {
      const decoded = JSON.parse(Buffer.from(params.nextToken, 'base64url').toString('utf8')) as {
        offset?: unknown;
        groupId?: unknown;
      };
      if (
        decoded.groupId !== groupId ||
        typeof decoded.offset !== 'number' ||
        !Number.isInteger(decoded.offset) ||
        decoded.offset < 0
      ) {
        throw new Error('bad cursor');
      }
      offset = decoded.offset;
    } catch {
      throw new ValidationError('nextToken is invalid', 'INVALID_CURSOR');
    }
  }

  return { groupId, limit, offset };
}

export function encodeLeaderboardCursor(groupId: string, offset: number): string {
  return Buffer.from(JSON.stringify({ groupId, offset }), 'utf8').toString('base64url');
}
