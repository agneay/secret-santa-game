import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { cleanupStaleConnection } from '../shared/connection-cleanup';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import { formatLobbyMessage, wsResponse } from '../shared/responses';
import type { ConnectionItem } from '../shared/types';
import { broadcastToParty } from '../utils/broadcast';
import {
  type ConnectionSender,
  createConnectionSender,
  managementEndpointFromContext,
} from '../utils/websocket-management';

export interface DisconnectDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  now?: () => Date;
  createSender?: (endpoint: string) => ConnectionSender;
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

  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  await cleanupStaleConnection(
    deps.ddb,
    deps.tableName,
    { connectionId, partyId: conn.partyId, userId: conn.userId },
    nowIso,
  );

  if (deps.createSender && event.requestContext.domainName && event.requestContext.stage) {
    try {
      const players = await queryPartyPlayers(deps.ddb, deps.tableName, conn.partyId);
      const sender = deps.createSender(
        managementEndpointFromContext(event.requestContext.domainName, event.requestContext.stage),
      );
      await broadcastToParty({
        players,
        payload: formatLobbyMessage(
          players.map((p) => ({ userId: p.userId, connected: p.connectionStatus === 'CONNECTED' })),
        ),
        sender,
        ddb: deps.ddb,
        tableName: deps.tableName,
        nowIso,
      });
    } catch (broadcastErr) {
      console.warn(
        JSON.stringify({
          event: 'ws_disconnect_lobby_broadcast_error',
          partyId: conn.partyId,
          error: (broadcastErr as Error).name,
        }),
      );
    }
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
      createSender: createConnectionSender,
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_disconnect_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to clean up WebSocket connection' });
  }
};
