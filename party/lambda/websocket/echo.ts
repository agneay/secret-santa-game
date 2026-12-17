import { DeleteCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { cleanupStaleConnection } from '../shared/connection-cleanup';
import { getDdbClient, partyKeys, requireTableName } from '../shared/dynamodb';
import { formatEchoMessage, formatErrorMessage, wsResponse } from '../shared/responses';
import type { ConnectionItem, PlayerItem } from '../shared/types';
import { isExpiredEpoch, parseEchoPayload, ValidationError } from '../shared/validation';
import {
  type ConnectionSender,
  createConnectionSender,
  managementEndpointFromContext,
} from '../utils/websocket-management';

export interface EchoDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  createSender: (endpoint: string) => ConnectionSender;
  now?: () => Date;
}

export async function handleEcho(
  event: APIGatewayProxyWebsocketEventV2,
  deps: EchoDeps,
): Promise<APIGatewayProxyResultV2> {
  const { connectionId, domainName, stage } = event.requestContext;
  if (!connectionId || !domainName || !stage) {
    return wsResponse(400, { error: 'Missing WebSocket request context' });
  }

  const nowDate = (deps.now ?? (() => new Date()))();
  const nowIso = nowDate.toISOString();
  const nowSec = Math.floor(nowDate.getTime() / 1000);

  const connRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.connection(connectionId),
      ConsistentRead: true,
    }),
  );
  const conn = connRes.Item as ConnectionItem | undefined;
  if (!conn || isExpiredEpoch(conn.expiresAt, nowSec)) {
    return wsResponse(403, { error: 'Connection is not active' });
  }

  const playerRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.player(conn.partyId, conn.userId),
      ConsistentRead: true,
    }),
  );
  const player = playerRes.Item as PlayerItem | undefined;
  if (!player || isExpiredEpoch(player.expiresAt, nowSec) || player.connectionId !== connectionId) {
    // Delete only this orphaned CONN# entry; never touch PLAYER# if a newer connectionId owns it.
    await deps.ddb.send(
      new DeleteCommand({
        TableName: deps.tableName,
        Key: partyKeys.connection(connectionId),
      }),
    );
    return wsResponse(403, { error: 'Connection is no longer active' });
  }

  const endpoint = managementEndpointFromContext(domainName, stage);
  const sender = deps.createSender(endpoint);

  let payload: ReturnType<typeof parseEchoPayload>;
  try {
    payload = parseEchoPayload(event.body);
  } catch (err) {
    if (err instanceof ValidationError) {
      const errorDelivery = await sender.postToConnection(
        connectionId,
        formatErrorMessage(err.code, err.message),
      );
      if (errorDelivery === 'gone') {
        await cleanupStaleConnection(
          deps.ddb,
          deps.tableName,
          { connectionId, partyId: conn.partyId, userId: conn.userId },
          nowIso,
        );
        return wsResponse(410, { error: 'Connection no longer exists' });
      }
      return wsResponse(400, { error: err.message });
    }
    throw err;
  }

  const delivery = await sender.postToConnection(
    connectionId,
    formatEchoMessage(conn.userId, conn.partyId, payload.message),
  );

  if (delivery === 'gone') {
    await cleanupStaleConnection(
      deps.ddb,
      deps.tableName,
      { connectionId, partyId: conn.partyId, userId: conn.userId },
      nowIso,
    );
    console.log(JSON.stringify({ event: 'ws_echo_gone', partyId: conn.partyId, userId: conn.userId, connectionId }));
    return wsResponse(410, { error: 'Connection no longer exists' });
  }

  console.log(JSON.stringify({ event: 'ws_echo_sent', partyId: conn.partyId, userId: conn.userId, connectionId }));
  return wsResponse(200);
}

export const handler = async (event: APIGatewayProxyWebsocketEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    return await handleEcho(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
      createSender: createConnectionSender,
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_echo_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to process echo message' });
  }
};
