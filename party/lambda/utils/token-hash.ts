import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOKEN_BYTES = 16; // 128-bit cryptographic token
const BASE64URL_TOKEN_RE = /^[A-Za-z0-9_-]{22,128}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

/** Generates a URL-safe cryptographically random join token (>= 128 bits of entropy). */
export function generateJoinToken(bytes = TOKEN_BYTES): string {
  if (!Number.isInteger(bytes) || bytes < TOKEN_BYTES) {
    throw new Error(`Join token requires at least ${TOKEN_BYTES} random bytes`);
  }
  return randomBytes(bytes).toString('base64url');
}

/** Validates format of a supplied raw join token without echoing the token in error messages. */
export function assertValidRawToken(token: unknown): string {
  if (typeof token !== 'string' || !BASE64URL_TOKEN_RE.test(token)) {
    throw new Error('Join token is missing or malformed');
  }
  return token;
}

/** Returns the lowercase SHA-256 hex digest of a valid raw join token. Never store the raw token. */
export function hashJoinToken(token: string): string {
  const valid = assertValidRawToken(token);
  return createHash('sha256').update(valid, 'utf8').digest('hex');
}

/** Constant-time verification of a raw join token against a stored SHA-256 hex digest. */
export function verifyJoinToken(rawToken: unknown, expectedHash: unknown): boolean {
  if (typeof rawToken !== 'string' || !BASE64URL_TOKEN_RE.test(rawToken)) {
    return false;
  }
  if (typeof expectedHash !== 'string' || !SHA256_HEX_RE.test(expectedHash)) {
    return false;
  }
  const actualBuf = Buffer.from(createHash('sha256').update(rawToken, 'utf8').digest('hex'), 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}
