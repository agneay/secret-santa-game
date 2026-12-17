import { DeleteCommand, GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { getDdbClient, partyKeys, requireTableName } from '../shared/dynamodb';
import { wsResponse } from '../shared/responses';
import type { ConnectionItem } from '../shared/types';

export interface DisconnectDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  now?: () => Date;
}

export async function handleDisconnect(
  event: APIGatewayProxyWebsocketEventV2,
  deps: DisconnectDeps,
): Promise<APIGatewayProxyResultV2> {
  const connectionId = event.requestContext.connectionId;
  if (!connectionId) {
    return wsResponse(200);
  }

  const connRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.connection(connectionId),
      ConsistentRead: true,
    }),
  );
  const conn = connRes.Item as ConnectionItem | undefined;
  if (!conn) {
    console.log(JSON.stringify({ event: 'ws_disconnect_noop', connectionId }));
    return wsResponse(200);
  }

  await deps.ddb.send(
    new DeleteCommand({
      TableName: deps.tableName,
      Key: partyKeys.connection(connectionId),
    }),
  );

  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  try {
    await deps.ddb.send(
      new UpdateCommand({
        TableName: deps.tableName,
        Key: partyKeys.player(conn.partyId, conn.userId),
        UpdateExpression: 'SET connectionStatus = :status, updatedAt = :now REMOVE connectionId',
        ConditionExpression: 'attribute_exists(PK) AND connectionId = :cid',
        ExpressionAttributeValues: {
          ':status': 'DISCONNECTED',
          ':now': nowIso,
          ':cid': connectionId,
        },
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
      throw err;
    }
    // Player record expired or already reconnected with a newer connectionId; leave it intact.
  }

  console.log(
    JSON.stringify({
      event: 'ws_disconnected',
      partyId: conn.partyId,
      userId: conn.userId,
      connectionId,
    }),
  );
  return wsResponse(200);
}

export const handler = async (event: APIGatewayProxyWebsocketEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    return await handleDisconnect(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_disconnect_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to clean up WebSocket connection' });
  }
};
