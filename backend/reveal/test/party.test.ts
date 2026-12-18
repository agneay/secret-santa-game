import { describe, expect, it } from 'vitest';
import { mockParty, OPEN_PARTY_MUTATION, requireId, RevealError, ticketsFromParty } from '../lambda/shared/party';

const players = ['u-1', 'u-2', 'u-3'];
const good = {
  gameSessionId: 'pty-123',
  endpoint: 'wss://abc123.execute-api.ap-south-1.amazonaws.com/prod',
  expiresAt: '2026-12-24T22:00:00Z',
  playerSessionIds: { 'u-1': 't1', 'u-2': 't2', 'u-3': 't3' },
};

describe('ticketsFromParty', () => {
  it('makes one ticket per player, in order', () => {
    expect(ticketsFromParty(good, players)).toEqual([
      { userId: 'u-1', gameSessionId: 'pty-123', endpoint: good.endpoint, playerSessionId: 't1' },
      { userId: 'u-2', gameSessionId: 'pty-123', endpoint: good.endpoint, playerSessionId: 't2' },
      { userId: 'u-3', gameSessionId: 'pty-123', endpoint: good.endpoint, playerSessionId: 't3' },
    ]);
  });

  it('rejects endpoints the openParty resolver would reject', () => {
    for (const endpoint of ['https://x.example/prod', 'wss://x.example/prod?token=1', 'wss://x.example/#a', 'ws://x.example']) {
      expect(() => ticketsFromParty({ ...good, endpoint }, players)).toThrow(/wss/);
    }
  });

  it('rejects a response missing a player token', () => {
    const { ['u-3']: _gone, ...partial } = good.playerSessionIds;
    void _gone;
    const err = (() => {
      try {
        ticketsFromParty({ ...good, playerSessionIds: partial }, players);
      } catch (e) {
        return e as RevealError;
      }
    })();
    expect(err?.name).toBe('InvalidPartyResponse');
  });

  it('rejects junk', () => {
    expect(() => ticketsFromParty(null, players)).toThrow(RevealError);
    expect(() => ticketsFromParty({ ...good, gameSessionId: '' }, players)).toThrow(RevealError);
  });
});

describe('mockParty', () => {
  it('has the contract shape and passes our own checks', () => {
    const p = mockParty('g-1', players);
    const tickets = ticketsFromParty(p, players);
    expect(tickets).toHaveLength(3);
    expect(new Set(tickets.map((t) => t.playerSessionId)).size).toBe(3);
  });
});

describe('requireId', () => {
  it('accepts ids and refuses path tricks', () => {
    expect(requireId('g-123', 'groupId')).toBe('g-123');
    expect(() => requireId('../x', 'groupId')).toThrow(RevealError);
    expect(() => requireId(42, 'groupId')).toThrow(RevealError);
  });
});

describe('OPEN_PARTY_MUTATION', () => {
  it('selects every Group field, so onGroupUpdated subscribers get full data', () => {
    for (const field of ['id', 'name', 'budget', 'currency', 'organiserId', 'members', 'displayName', 'city', 'avatarKey', 'offLimits', 'status', 'revealAt']) {
      expect(OPEN_PARTY_MUTATION).toMatch(new RegExp(`\\b${field}\\b`));
    }
  });
});
