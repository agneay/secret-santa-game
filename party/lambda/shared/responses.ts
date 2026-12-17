import type { APIGatewayProxyResultV2 } from 'aws-lambda';

export function wsResponse(statusCode: number, body?: unknown): APIGatewayProxyResultV2 {
  return body === undefined
    ? { statusCode }
    : { statusCode, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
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
