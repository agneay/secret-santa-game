/**
 * Pure helpers for the Party API (contract §2) and the openParty mutation (contract §1).
 * No AWS calls, so they unit-test.
 */
import { randomBytes } from 'node:crypto';

export class RevealError extends Error {
  /** The name becomes the Step Functions error type, so the state machine can choose to retry. */
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

const ID_RE = /^[A-Za-z0-9:_-]{1,64}$/;
export function requireId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) throw new RevealError('BadInput', `${field} is missing or invalid`);
  return value;
}

export interface PartyResponse {
  gameSessionId: string;
  endpoint: string;
  expiresAt?: string;
  playerSessionIds: Record<string, string>;
}

export interface TicketInput {
  userId: string;
  gameSessionId: string;
  endpoint: string;
  playerSessionId: string;
}

/** Same rule as the openParty resolver: a secure WebSocket URL with no query string. */
const WSS_RE = /^wss:\/\/[^\s/?#]+(\/[^\s?#]*)?$/;

/** Checks the Party API's answer and turns it into one ticket per player. Throws InvalidPartyResponse. */
export function ticketsFromParty(party: unknown, playerIds: string[]): TicketInput[] {
  const p = party as Partial<PartyResponse> | null;
  const bad = (why: string) => new RevealError('InvalidPartyResponse', `Party API response ${why}`);
  if (!p || typeof p !== 'object') throw bad('is not an object');
  if (typeof p.gameSessionId !== 'string' || !p.gameSessionId || p.gameSessionId.length > 128) throw bad('has no gameSessionId');
  if (typeof p.endpoint !== 'string' || p.endpoint.length > 512 || !WSS_RE.test(p.endpoint)) {
    throw bad('endpoint is not a wss:// URL without a query string');
  }
  const tokens = p.playerSessionIds;
  if (!tokens || typeof tokens !== 'object') throw bad('has no playerSessionIds');
  return playerIds.map((userId) => {
    const token = tokens[userId];
    if (typeof token !== 'string' || !token || token.length > 2048) throw bad('is missing a token for a player');
    return { userId, gameSessionId: p.gameSessionId!, endpoint: p.endpoint!, playerSessionId: token };
  });
}

/** Stand-in for Prasanna's POST /party until it's deployed. Same shape as the real thing. */
export function mockParty(groupId: string, playerIds: string[]): PartyResponse {
  return {
    gameSessionId: `pty-mock-${groupId}`,
    endpoint: 'wss://mock-party.execute-api.ap-south-1.amazonaws.com/prod',
    expiresAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
    playerSessionIds: Object.fromEntries(playerIds.map((id) => [id, `mock-${randomBytes(12).toString('hex')}`])),
  };
}

/**
 * Selects every Group field, because subscribers to onGroupUpdated receive exactly what this
 * mutation returns. Keep it in step with `type Group` in backend/schema.graphql.
 */
export const OPEN_PARTY_MUTATION = /* GraphQL */ `
  mutation OpenParty($groupId: ID!, $tickets: [PartyTicketInput!]!) {
    openParty(groupId: $groupId, tickets: $tickets) {
      id
      name
      budget
      currency
      organiserId
      members { userId displayName city avatarKey }
      offLimits { a b }
      status
      revealAt
    }
  }
`;
