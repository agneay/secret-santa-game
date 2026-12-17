import { describe, expect, it } from 'vitest';
import {
  assertValidRawToken,
  generateJoinToken,
  hashJoinToken,
  TOKEN_BYTES,
  verifyJoinToken,
} from '../lambda/utils/token-hash';
import { buildSeedRecords } from '../scripts/seed-party';

describe('token-hash utilities', () => {
  it('generates at least 128 bits of URL-safe randomness', () => {
    const token = generateJoinToken();
    expect(Buffer.from(token, 'base64url').length).toBeGreaterThanOrEqual(TOKEN_BYTES);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22,}$/);
    expect(token).not.toMatch(/[+/=]/);
    expect(() => generateJoinToken(8)).toThrow(/at least 16 random bytes/);
  });

  it('hashes deterministically to 64-char SHA-256 hex and differs for distinct tokens', () => {
    const t1 = generateJoinToken();
    const t2 = generateJoinToken();
    const h1a = hashJoinToken(t1);
    const h1b = hashJoinToken(t1);
    const h2 = hashJoinToken(t2);

    expect(h1a).toBe(h1b);
    expect(h1a).toMatch(/^[0-9a-f]{64}$/);
    expect(h1a).not.toBe(h2);
  });

  it('verifies valid tokens in constant time and rejects invalid tokens or hashes', () => {
    const token = generateJoinToken();
    const hash = hashJoinToken(token);

    expect(verifyJoinToken(token, hash)).toBe(true);
    expect(verifyJoinToken(generateJoinToken(), hash)).toBe(false);
    expect(verifyJoinToken('short', hash)).toBe(false);
    expect(verifyJoinToken(token, 'not-a-sha256')).toBe(false);
  });

  it('rejects missing or malformed raw tokens without echoing the input', () => {
    const bad = 'bad token with spaces!@#';
    expect(() => assertValidRawToken(undefined)).toThrow(/missing or malformed/);
    expect(() => assertValidRawToken('')).toThrow(/missing or malformed/);
    expect(() => assertValidRawToken(bad)).toThrow(/missing or malformed/);
    try {
      assertValidRawToken(bad);
    } catch (err) {
      expect((err as Error).message).not.toContain(bad);
    }
  });

  it('seed helper stores only the token hash in DynamoDB items, never the raw token', () => {
    const seeded = buildSeedRecords({ groupId: 'g-1', userIds: ['u-1', 'u-2'], partyId: 'pty-seed1' });
    const serialized = JSON.stringify([seeded.groupItem, seeded.metaItem, ...seeded.players.map((p) => p.item)]);
    for (const p of seeded.players) {
      expect(serialized).not.toContain(p.rawJoinToken);
      expect(serialized).toContain(hashJoinToken(p.rawJoinToken));
    }
  });
});
