import { DeleteCommand, GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleConnect, handler as connectHandler } from '../lambda/websocket/connect';
import { handleDisconnect, handler as disconnectHandler } from '../lambda/websocket/disconnect';
import { handleEcho, handler as echoHandler } from '../lambda/websocket/echo';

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

/**
 * Stateful in-memory DynamoDB mock enforcing optimistic concurrency for $connect/$disconnect/echo.
 */
function createInMemoryPartyDdb(initialItems: Record<string, Record<string, unknown>>) {
  const store = new Map<string, Record<string, unknown>>(
    Object.entries(initialItems).map(([k, v]) => [k, { ...v }]),
  );
  const keyOf = (key: Record<string, unknown>) => `${key.PK}|${key.SK}`;

  const ddb = {
    send: vi.fn(async (cmd: unknown) => {
      if (cmd instanceof GetCommand) {
        const item = store.get(keyOf(cmd.input.Key as Record<string, unknown>));
        return { Item: item ? { ...item } : undefined };
      }

      if (cmd instanceof DeleteCommand) {
        store.delete(keyOf(cmd.input.Key as Record<string, unknown>));
        return {};
      }

      if (cmd instanceof UpdateCommand) {
        const k = keyOf(cmd.input.Key as Record<string, unknown>);
        const current = store.get(k);
        const vals = cmd.input.ExpressionAttributeValues as Record<string, unknown>;
        if (!current || current.connectionId !== vals[':cid']) {
          const err = new Error('Conditional check failed');
          err.name = 'ConditionalCheckFailedException';
          throw err;
        }
        const next: Record<string, unknown> = { ...current, connectionStatus: vals[':status'], updatedAt: vals[':now'] };
        delete next.connectionId;
        store.set(k, next);
        return {};
      }

      if (cmd instanceof TransactWriteCommand) {
        const items = cmd.input.TransactItems ?? [];
        // Validate all conditions atomically before mutating store.
        for (const tx of items) {
          if (tx.Put) {
            const k = keyOf({ PK: tx.Put.Item?.PK, SK: tx.Put.Item?.SK });
            if (tx.Put.ConditionExpression?.includes('attribute_not_exists(PK)') && store.has(k)) {
              const err = new Error('Transaction canceled');
              err.name = 'TransactionCanceledException';
              throw err;
            }
          }
          if (tx.Update) {
            const k = keyOf(tx.Update.Key as Record<string, unknown>);
            const current = store.get(k);
            const cond = tx.Update.ConditionExpression ?? '';
            const vals = (tx.Update.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
            if (!current || typeof current.expiresAt !== 'number' || current.expiresAt <= (vals[':nowEpoch'] as number)) {
              const err = new Error('Transaction canceled');
              err.name = 'TransactionCanceledException';
              throw err;
            }
            if (cond.includes('attribute_not_exists(connectionId)') && current.connectionId !== undefined) {
              const err = new Error('Transaction canceled');
              err.name = 'TransactionCanceledException';
              throw err;
            }
            if (cond.includes('connectionId = :expectedCid') && current.connectionId !== vals[':expectedCid']) {
              const err = new Error('Transaction canceled');
              err.name = 'TransactionCanceledException';
              throw err;
            }
          }
        }
        // Apply mutations atomically.
        for (const tx of items) {
          if (tx.Put?.Item) {
            store.set(keyOf({ PK: tx.Put.Item.PK, SK: tx.Put.Item.SK }), { ...tx.Put.Item });
          } else if (tx.Update) {
            const k = keyOf(tx.Update.Key as Record<string, unknown>);
            const current = store.get(k)!;
            const vals = (tx.Update.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
            store.set(k, {
              ...current,
              connectionId: vals[':cid'],
              connectionStatus: vals[':status'],
              updatedAt: vals[':now'],
            });
          } else if (tx.Delete) {
            store.delete(keyOf(tx.Delete.Key as Record<string, unknown>));
          }
        }
        return {};
      }
      return {};
    }),
  } as unknown as DynamoDBDocumentClient;

  return { ddb, store };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WebSocket handlers ($connect, $disconnect, echo)', () => {
  const basePlayer = {
    PK: 'PARTY#pty-1',
    SK: 'PLAYER#u-1',
    partyId: 'pty-1',
    groupId: 'g-1',
    userId: 'u-1',
    connectionStatus: 'PENDING',
    expiresAt: FUTURE_SEC,
  };

  it('$connect stores CONN# record and updates PLAYER# with attribute_not_exists(connectionId)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb, store } = createInMemoryPartyDdb({ 'PARTY#pty-1|PLAYER#u-1': basePlayer });

    const res = await handleConnect(
      wsEvent('conn-1', undefined, { partyId: 'pty-1', groupId: 'g-1', userId: 'u-1' }),
      { ddb, tableName: 'PartyState', now: () => NOW },
    );

    expect(res).toEqual({ statusCode: 200 });
    expect(store.get('CONN#conn-1|META')).toMatchObject({
      connectionId: 'conn-1',
      partyId: 'pty-1',
      userId: 'u-1',
      connectionStatus: 'CONNECTED',
    });
    expect(store.get('PARTY#pty-1|PLAYER#u-1')).toMatchObject({
      connectionId: 'conn-1',
      connectionStatus: 'CONNECTED',
    });
  });

  it('normal reconnect replaces old CONN# record and updates PLAYER# connectionId', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb, store } = createInMemoryPartyDdb({
      'PARTY#pty-1|PLAYER#u-1': { ...basePlayer, connectionId: 'conn-old', connectionStatus: 'CONNECTED' },
      'CONN#conn-old|META': {
        PK: 'CONN#conn-old',
        SK: 'META',
        connectionId: 'conn-old',
        partyId: 'pty-1',
        groupId: 'g-1',
        userId: 'u-1',
        expiresAt: FUTURE_SEC,
      },
    });

    const res = await handleConnect(
      wsEvent('conn-new', undefined, { partyId: 'pty-1', groupId: 'g-1', userId: 'u-1' }),
      { ddb, tableName: 'PartyState', now: () => NOW },
    );

    expect(res).toEqual({ statusCode: 200 });
    expect(store.has('CONN#conn-old|META')).toBe(false);
    expect(store.get('CONN#conn-new|META')).toBeDefined();
    expect(store.get('PARTY#pty-1|PLAYER#u-1')?.connectionId).toBe('conn-new');
  });

  it('concurrent $connect race rejects losing connection with 409 and leaves zero orphaned CONN# records', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ddb, store } = createInMemoryPartyDdb({ 'PARTY#pty-1|PLAYER#u-1': basePlayer });

    // Force both GetCommands to resolve before either TransactWriteCommand executes.
    const origSend = ddb.send as unknown as (cmd: unknown) => Promise<unknown>;
    let readCount = 0;
    let releaseReads!: () => void;
    const bothRead = new Promise<void>((r) => {
      releaseReads = r;
    });
    const gate = vi.fn(async (cmd: unknown) => {
      if (cmd instanceof GetCommand) {
        const res = await origSend(cmd);
        readCount++;
        if (readCount === 2) releaseReads();
        await bothRead;
        return res;
      }
      return origSend(cmd);
    });
    const racedDdb = { send: gate } as unknown as DynamoDBDocumentClient;

    const [r1, r2] = await Promise.all([
      handleConnect(wsEvent('conn-A', undefined, { partyId: 'pty-1', groupId: 'g-1', userId: 'u-1' }), {
        ddb: racedDdb,
        tableName: 'PartyState',
        now: () => NOW,
      }),
      handleConnect(wsEvent('conn-B', undefined, { partyId: 'pty-1', groupId: 'g-1', userId: 'u-1' }), {
        ddb: racedDdb,
        tableName: 'PartyState',
        now: () => NOW,
      }),
    ]);

    const codes = [(r1 as { statusCode: number }).statusCode, (r2 as { statusCode: number }).statusCode].sort();
    expect(codes).toEqual([200, 409]);

    // Exactly one CONN# exists, matching PLAYER.connectionId (no orphaned CONN# for the 409 loser).
    const activeCid = store.get('PARTY#pty-1|PLAYER#u-1')?.connectionId;
    expect(activeCid).toBe('conn-A');
    expect(store.has('CONN#conn-A|META')).toBe(true);
    expect(store.has('CONN#conn-B|META')).toBe(false);
  });

  it('old superseded connection cannot send echo messages and leaves newer PLAYER# connection intact', async () => {
    const { ddb, store } = createInMemoryPartyDdb({
      'PARTY#pty-1|PLAYER#u-1': { ...basePlayer, connectionId: 'conn-new', connectionStatus: 'CONNECTED' },
      'CONN#conn-old|META': {
        PK: 'CONN#conn-old',
        SK: 'META',
        connectionId: 'conn-old',
        partyId: 'pty-1',
        groupId: 'g-1',
        userId: 'u-1',
        expiresAt: FUTURE_SEC,
      },
      'CONN#conn-new|META': {
        PK: 'CONN#conn-new',
        SK: 'META',
        connectionId: 'conn-new',
        partyId: 'pty-1',
        groupId: 'g-1',
        userId: 'u-1',
        expiresAt: FUTURE_SEC,
      },
    });
    const createSender = vi.fn();

    const res = await handleEcho(wsEvent('conn-old', JSON.stringify({ action: 'echo', message: 'hi' })), {
      ddb,
      tableName: 'PartyState',
      createSender,
      now: () => NOW,
    });

    expect(res).toMatchObject({ statusCode: 403 });
    expect(createSender).not.toHaveBeenCalled();
    expect(store.has('CONN#conn-old|META')).toBe(false);
    expect(store.get('PARTY#pty-1|PLAYER#u-1')?.connectionId).toBe('conn-new');
    expect(store.has('CONN#conn-new|META')).toBe(true);
  });

  it('$disconnect deletes CONN#, clears PLAYER#, preserves newer connection on conflict, and rethrows fatal errors', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb, store } = createInMemoryPartyDdb({
      'PARTY#pty-1|PLAYER#u-1': { ...basePlayer, connectionId: 'conn-1', connectionStatus: 'CONNECTED' },
      'CONN#conn-1|META': {
        PK: 'CONN#conn-1',
        SK: 'META',
        connectionId: 'conn-1',
        partyId: 'pty-1',
        groupId: 'g-1',
        userId: 'u-1',
        expiresAt: FUTURE_SEC,
      },
    });

    const ok = await handleDisconnect(wsEvent('conn-1'), { ddb, tableName: 'PartyState', now: () => NOW });
    expect(ok).toEqual({ statusCode: 200 });
    expect(store.has('CONN#conn-1|META')).toBe(false);
    expect(store.get('PARTY#pty-1|PLAYER#u-1')).toMatchObject({ connectionStatus: 'DISCONNECTED' });
    expect(store.get('PARTY#pty-1|PLAYER#u-1')?.connectionId).toBeUndefined();

    // Missing record is graceful noop.
    expect(await handleDisconnect(wsEvent('conn-missing'), { ddb, tableName: 'PartyState', now: () => NOW })).toEqual({
      statusCode: 200,
    });

    // ConditionalCheckFailedException when PLAYER already holds a newer connectionId preserves it.
    store.set('CONN#conn-stale|META', {
      PK: 'CONN#conn-stale',
      SK: 'META',
      connectionId: 'conn-stale',
      partyId: 'pty-1',
      groupId: 'g-1',
      userId: 'u-1',
      expiresAt: FUTURE_SEC,
    });
    store.set('PARTY#pty-1|PLAYER#u-1', { ...basePlayer, connectionId: 'conn-newer', connectionStatus: 'CONNECTED' });

    const conflictOk = await handleDisconnect(wsEvent('conn-stale'), { ddb, tableName: 'PartyState', now: () => NOW });
    expect(conflictOk).toEqual({ statusCode: 200 });
    expect(store.has('CONN#conn-stale|META')).toBe(false);
    expect(store.get('PARTY#pty-1|PLAYER#u-1')?.connectionId).toBe('conn-newer');

    // Unexpected DynamoDB error rethrows.
    const failingDdb = { send: vi.fn().mockRejectedValue(new Error('DynamoUnavailable')) } as unknown as DynamoDBDocumentClient;
    await expect(handleDisconnect(wsEvent('conn-1'), { ddb: failingDdb, tableName: 'PartyState' })).rejects.toThrow(
      'DynamoUnavailable',
    );
  });

  it('echo sends structured error frames via Management API on malformed, unsupported, and oversized messages without logging payloads', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb } = createInMemoryPartyDdb({
      'PARTY#pty-1|PLAYER#u-1': { ...basePlayer, connectionId: 'conn-1', connectionStatus: 'CONNECTED' },
      'CONN#conn-1|META': {
        PK: 'CONN#conn-1',
        SK: 'META',
        connectionId: 'conn-1',
        partyId: 'pty-1',
        groupId: 'g-1',
        userId: 'u-1',
        expiresAt: FUTURE_SEC,
      },
    });
    const posted: unknown[] = [];
    const createSender = () => ({
      postToConnection: vi.fn(async (_cid: string, data: unknown) => {
        posted.push(data);
        return 'sent' as const;
      }),
    });

    const badJson = await handleEcho(wsEvent('conn-1', '{secret-malformed'), { ddb, tableName: 'PartyState', createSender, now: () => NOW });
    expect(badJson).toMatchObject({ statusCode: 400 });
    expect(posted[0]).toMatchObject({ type: 'error', code: 'INVALID_JSON' });

    const badAction = await handleEcho(wsEvent('conn-1', JSON.stringify({ action: 'tap' })), { ddb, tableName: 'PartyState', createSender, now: () => NOW });
    expect(badAction).toMatchObject({ statusCode: 400 });
    expect(posted[1]).toMatchObject({ type: 'error', code: 'UNSUPPORTED_ACTION' });

    const tooBig = await handleEcho(wsEvent('conn-1', JSON.stringify({ action: 'echo', message: 'x'.repeat(1200) })), {
      ddb,
      tableName: 'PartyState',
      createSender,
      now: () => NOW,
    });
    expect(tooBig).toMatchObject({ statusCode: 400 });
    expect(posted[2]).toMatchObject({ type: 'error', code: 'MESSAGE_TOO_LARGE' });
    expect(logSpy.mock.calls.flat().join(' ')).not.toContain('secret-malformed');
  });

  it('echo handles GoneException using shared cleanup without clobbering newer connections', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { ddb, store } = createInMemoryPartyDdb({
      'PARTY#pty-1|PLAYER#u-1': { ...basePlayer, connectionId: 'conn-1', connectionStatus: 'CONNECTED' },
      'CONN#conn-1|META': {
        PK: 'CONN#conn-1',
        SK: 'META',
        connectionId: 'conn-1',
        partyId: 'pty-1',
        groupId: 'g-1',
        userId: 'u-1',
        expiresAt: FUTURE_SEC,
      },
    });

    let usedEndpoint = '';
    const goneRes = await handleEcho(wsEvent('conn-1', JSON.stringify({ action: 'echo', message: 'ping' })), {
      ddb,
      tableName: 'PartyState',
      now: () => NOW,
      createSender: (endpoint) => {
        usedEndpoint = endpoint;
        return { postToConnection: vi.fn(async () => 'gone' as const) };
      },
    });
    expect(usedEndpoint).toBe('https://abc123.execute-api.ap-south-1.amazonaws.com/prod');
    expect(goneRes).toMatchObject({ statusCode: 410 });
    expect(store.has('CONN#conn-1|META')).toBe(false);
    expect(store.get('PARTY#pty-1|PLAYER#u-1')?.connectionStatus).toBe('DISCONNECTED');
    expect(store.get('PARTY#pty-1|PLAYER#u-1')?.connectionId).toBeUndefined();
  });

  it('exported Lambda handler wrappers return 500 safely when PARTY_STATE_TABLE is missing', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const prev = process.env.PARTY_STATE_TABLE;
    delete process.env.PARTY_STATE_TABLE;
    try {
      expect(await connectHandler(wsEvent('conn-1', undefined, { partyId: 'pty-1', groupId: 'g-1', userId: 'u-1' }))).toMatchObject({
        statusCode: 500,
      });
      expect(await disconnectHandler(wsEvent('conn-1'))).toMatchObject({ statusCode: 500 });
      expect(await echoHandler(wsEvent('conn-1', JSON.stringify({ action: 'echo' })))).toMatchObject({ statusCode: 500 });
      expect(errSpy).toHaveBeenCalledTimes(3);
    } finally {
      if (prev !== undefined) process.env.PARTY_STATE_TABLE = prev;
    }
  });
});
