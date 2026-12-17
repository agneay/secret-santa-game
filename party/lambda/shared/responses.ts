import type { APIGatewayProxyResultV2 } from 'aws-lambda';
import type { LeaderboardEntry } from './types';

export function wsResponse(statusCode: number, body?: unknown): APIGatewayProxyResultV2 {
  return body === undefined
    ? { statusCode }
    : { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

export function httpJson(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return {
    statusCode,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export interface WsServerMessage {
  type: string;
  [key: string]: unknown;
}

export function formatEchoMessage(userId: string, partyId: string, message: unknown): WsServerMessage {
  return {
    type: 'echo',
    partyId,
    userId,
    message: message ?? null,
    serverTime: new Date().toISOString(),
  };
}

export function formatErrorMessage(code: string, message: string): WsServerMessage {
  return {
    type: 'error',
    code,
    message,
  };
}

export function formatLobbyMessage(players: Array<{ userId: string; connected: boolean }>): WsServerMessage {
  const sorted = [...players].sort((a, b) => a.userId.localeCompare(b.userId));
  return {
    type: 'lobby',
    players: sorted,
  };
}

export function formatCountdownMessage(
  round: number,
  startsAt: string,
  endsAt: string,
  serverTime: string,
): WsServerMessage {
  return {
    type: 'countdown',
    round,
    startsAt,
    endsAt,
    serverTime,
  };
}

export function formatProgressMessage(
  round: number,
  scores: Record<string, number>,
  serverTime: string,
): WsServerMessage {
  return {
    type: 'progress',
    round,
    scores,
    serverTime,
  };
}

export function formatResultsMessage(
  round: number,
  entries: LeaderboardEntry[],
  winner: string | null,
  serverTime: string,
): WsServerMessage {
  return {
    type: 'results',
    round,
    entries,
    winner,
    serverTime,
  };
}
