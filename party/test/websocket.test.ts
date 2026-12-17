import { DeleteCommand, GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleConnect } from '../lambda/websocket/connect';
import { handleDisconnect } from '../lambda/websocket/disconnect';
import { handleEcho } from '../lambda/websocket/echo';

const NOW = new Date('2026-12-17T16:00:00.000Z');
const NOW_SEC = Math.floor(NOW.getTime() / 1000);
const FUTURE_SEC = NOW_SEC + 3600;

function wsEvent(
  connectionId: string,
  body?: string,
  authorizer?: Record<string, string>,
): APIGatewayProxyWebsocketEventV2 & {
  requestContext: APIGatewayProxyWebsocketEventV2['requestContext'] & { authorizer?: Record<string, string> };
} {
  return {
    isBase64Encoded: false,
    body,
    requestContext: {
      routeKey: '$default',
      eventType: 'MESSAGE',
      extendedRequestId: 'ext-1',
      requestTime: '17/Dec/2026:16:00:00 +0000',
      messageDirection: 'IN',
      stage: 'prod',
      connectedAt: NOW.getTime(),
      requestTimeEpoch: NOW.getTime(),
      requestId: 'req-1',
      messageId: 'msg-1',
      domainName: 'abc123.execute-api.ap-south-1.amazonaws.com',
      connectionId,
      apiId: 'abc123',
      ...(authorizer ? { authorizer } : {}),
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WebSocket handlers ($connect, $disconnect, echo)', () => {
  it('$connect stores CONN# record and updates PLAYER# record in a transaction', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const sent: unknown[] = [];
    const ddb = {
      send: vi.fn(async (cmd: unknown) => {
        sent.push(cmd);
        if (cmd instanceof GetCommand) {
          return {
            Item: {
              PK: 'PARTY#pty-1',
              SK: 'PLAYER#u-1',
              partyId: 'pty-1',
              groupId: 'g-1',
              userId: 'u-1',
              connectionStatus: 'PENDING',
              expiresAt: FUTURE_SEC,
            },
          };
        }
        return {};
      }),
    } as unknown as DynamoDBDocumentClient;

    const res = await handleConnect(
      wsEvent('conn-1', undefined, { partyId: 'pty-1', groupId: 'g-1', userId: 'u-1' }),
      { ddb, tableName: 'PartyState', now: () => NOW },
    );

    expect(res).toEqual({ statusCode: 200 });
    const tx = sent.find((c) => c instanceof TransactWriteCommand) as TransactWriteCommand;
    expect(tx.input.TransactItems).toHaveLength(2);
    expect(tx.input.TransactItems?.[0].Put?.Item).toMatchObject({
      PK: 'CONN#conn-1',
      SK: 'META',
      partyId: 'pty-1',
      userId: 'u-1',
      connectionStatus: 'CONNECTED',
    });
    expect(tx.input.TransactItems?.[1].Update?.Key).toEqual({
      PK: 'PARTY#pty-1',
      SK: 'PLAYER#u-1',
    });
  });

  it('$connect replaces an earlier connectionId safely on reconnect', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const sent: unknown[] = [];
    const ddb = {
      send: vi.fn(async (cmd: unknown) => {
        sent.push(cmd);
        if (cmd instanceof GetCommand) {
          return {
            Item: {
              PK: 'PARTY#pty-1',
              SK: 'PLAYER#u-1',
              partyId: 'pty-1',
              groupId: 'g-1',
              userId: 'u-1',
              connectionId: 'conn-old',
              connectionStatus: 'CONNECTED',
              expiresAt: FUTURE_SEC,
            },
          };
        }
        return {};
      }),
    } as unknown as DynamoDBDocumentClient;

    const res = await handleConnect(
      wsEvent('conn-new', undefined, { partyId: 'pty-1', groupId: 'g-1', userId: 'u-1' }),
      { ddb, tableName: 'PartyState', now: () => NOW },
    );

    expect(res).toEqual({ statusCode: 200 });
    const tx = sent.find((c) => c instanceof TransactWriteCommand) as TransactWriteCommand;
    expect(tx.input.TransactItems).toHaveLength(3);
    expect(tx.input.TransactItems?.[2].Delete?.Key).toEqual({ PK: 'CONN#conn-old', SK: 'META' });
  });

  it('$disconnect deletes existing connection and conditionally updates player record', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const sent: unknown[] = [];
    const ddb = {
      send: vi.fn(async (cmd: unknown) => {
        sent.push(cmd);
        if (cmd instanceof GetCommand) {
          return {
            Item: {
              PK: 'CONN#conn-1',
              SK: 'META',
              connectionId: 'conn-1',
              partyId: 'pty-1',
              groupId: 'g-1',
              userId: 'u-1',
              expiresAt: FUTURE_SEC,
            },
          };
        }
        return {};
      }),
    } as unknown as DynamoDBDocumentClient;

    const res = await handleDisconnect(wsEvent('conn-1'), { ddb, tableName: 'PartyState', now: () => NOW });
    expect(res).toEqual({ statusCode: 200 });
    expect(sent.some((c) => c instanceof DeleteCommand)).toBe(true);
    const upd = sent.find((c) => c instanceof UpdateCommand) as UpdateCommand;
    expect(upd.input.ConditionExpression).toContain('connectionId = :cid');
  });

  it('$disconnect handles missing connection record gracefully', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const sent: unknown[] = [];
    const ddb = {
      send: vi.fn(async (cmd: unknown) => {
        sent.push(cmd);
        return { Item: undefined };
      }),
    } as unknown as DynamoDBDocumentClient;

    const res = await handleDisconnect(wsEvent('conn-gone'), { ddb, tableName: 'PartyState', now: () => NOW });
    expect(res).toEqual({ statusCode: 200 });
    expect(sent).toHaveLength(1);
  });

  it('echo validates message format and size limit', async () => {
    const ddb = { send: vi.fn() } as unknown as DynamoDBDocumentClient;
    const createSender = vi.fn();

    const invalidJson = await handleEcho(wsEvent('conn-1', '{bad'), {
      ddb,
      tableName: 'PartyState',
      createSender,
    });
    expect(invalidJson).toMatchObject({ statusCode: 400 });

    const wrongAction = await handleEcho(wsEvent('conn-1', JSON.stringify({ action: 'tap' })), {
      ddb,
      tableName: 'PartyState',
      createSender,
    });
    expect(wrongAction).toMatchObject({ statusCode: 400 });

    const tooLarge = await handleEcho(
      wsEvent('conn-1', JSON.stringify({ action: 'echo', message: 'a'.repeat(1200) })),
      { ddb, tableName: 'PartyState', createSender },
    );
    expect(tooLarge).toMatchObject({ statusCode: 400 });
    expect(createSender).not.toHaveBeenCalled();
  });

  it('echo posts response via Management API and cleans up stale GoneException connections', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const deletedKeys: unknown[] = [];
    const ddb = {
      send: vi.fn(async (cmd: unknown) => {
        if (cmd instanceof GetCommand) {
          return {
            Item: {
              PK: 'CONN#conn-1',
              SK: 'META',
              connectionId: 'conn-1',
              partyId: 'pty-1',
              groupId: 'g-1',
              userId: 'u-1',
              expiresAt: FUTURE_SEC,
            },
          };
        }
        if (cmd instanceof DeleteCommand) {
          deletedKeys.push(cmd.input.Key);
        }
        return {};
      }),
    } as unknown as DynamoDBDocumentClient;

    let usedEndpoint = '';
    const okRes = await handleEcho(wsEvent('conn-1', JSON.stringify({ action: 'echo', message: 'ping' })), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
      createSender: (endpoint) => {
        usedEndpoint = endpoint;
        return { postToConnection: vi.fn(async () => 'sent' as const) };
      },
    });
    expect(okRes).toEqual({ statusCode: 200 });
    expect(usedEndpoint).toBe('https://abc123.execute-api.ap-south-1.amazonaws.com/prod');

    const goneRes = await handleEcho(wsEvent('conn-1', JSON.stringify({ action: 'echo', message: 'ping' })), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
      createSender: () => ({ postToConnection: vi.fn(async () => 'gone' as const) }),
    });
    expect(goneRes).toMatchObject({ statusCode: 410 });
    expect(deletedKeys).toEqual([{ PK: 'CONN#conn-1', SK: 'META' }]);
  });
});
