import { DeleteCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { getDdbClient, partyKeys, requireTableName } from '../shared/dynamodb';
import { formatEchoMessage, wsResponse } from '../shared/responses';
import type { ConnectionItem } from '../shared/types';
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
  nowSeconds?: () => number;
}

export async function handleEcho(
  event: APIGatewayProxyWebsocketEventV2,
  deps: EchoDeps,
): Promise<APIGatewayProxyResultV2> {
  const { connectionId, domainName, stage } = event.requestContext;
  if (!connectionId || !domainName || !stage) {
    return wsResponse(400, { error: 'Missing WebSocket request context' });
  }

  let payload: ReturnType<typeof parseEchoPayload>;
  try {
    payload = parseEchoPayload(event.body);
  } catch (err) {
    if (err instanceof ValidationError) {
      return wsResponse(400, { error: err.message });
    }
    throw err;
  }

  const connRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.connection(connectionId),
      ConsistentRead: true,
    }),
  );
  const conn = connRes.Item as ConnectionItem | undefined;
  const nowSec = (deps.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))();
  if (!conn || isExpiredEpoch(conn.expiresAt, nowSec)) {
    return wsResponse(403, { error: 'Connection is not active' });
  }

  const endpoint = managementEndpointFromContext(domainName, stage);
  const sender = deps.createSender(endpoint);
  const delivery = await sender.postToConnection(
    connectionId,
    formatEchoMessage(conn.userId, conn.partyId, payload.message),
  );

  if (delivery === 'gone') {
    await deps.ddb.send(
      new DeleteCommand({
        TableName: deps.tableName,
        Key: partyKeys.connection(connectionId),
      }),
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
