import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import { formatLobbyMessage, wsResponse } from '../shared/responses';
import type { ConnectionItem, PlayerItem } from '../shared/types';
import { isExpiredEpoch, validateId } from '../shared/validation';
import { broadcastToParty } from '../utils/broadcast';
import {
  type ConnectionSender,
  createConnectionSender,
  managementEndpointFromContext,
} from '../utils/websocket-management';

export interface ConnectDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  now?: () => Date;
  createSender?: (endpoint: string) => ConnectionSender;
}

type WebsocketEventWithAuthorizer = APIGatewayProxyWebsocketEventV2 & {
  requestContext: APIGatewayProxyWebsocketEventV2['requestContext'] & {
    authorizer?: Record<string, string | undefined>;
  };
};

export async function handleConnect(
  event: WebsocketEventWithAuthorizer,
  deps: ConnectDeps,
): Promise<APIGatewayProxyResultV2> {
  const connectionId = event.requestContext.connectionId;
  const auth = event.requestContext.authorizer;
  if (!connectionId || !auth) {
    return wsResponse(401, { error: 'Unauthorized connection' });
  }

  let partyId: string;
  let groupId: string;
  let userId: string;
  try {
    partyId = validateId(auth.partyId, 'partyId');
    groupId = validateId(auth.groupId, 'groupId');
    userId = validateId(auth.userId, 'userId');
  } catch {
    return wsResponse(401, { error: 'Invalid authorizer context' });
  }

  const nowDate = (deps.now ?? (() => new Date()))();
  const nowIso = nowDate.toISOString();
  const nowSec = Math.floor(nowDate.getTime() / 1000);

  const playerRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.player(partyId, userId),
      ConsistentRead: true,
    }),
  );
  const player = playerRes.Item as PlayerItem | undefined;
  if (!player || isExpiredEpoch(player.expiresAt, nowSec)) {
    return wsResponse(403, { error: 'Party session is unavailable or expired' });
  }

  const connectionItem: ConnectionItem = {
    ...partyKeys.connection(connectionId),
    connectionId,
    partyId,
    groupId,
    userId,
    connectionStatus: 'CONNECTED',
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt: player.expiresAt,
  };

  // Optimistic concurrency: ensure PLAYER#<userId>.connectionId did not change since our read.
  const expectedOldCid = player.connectionId;
  const updateCondition = expectedOldCid
    ? 'attribute_exists(PK) AND expiresAt > :nowEpoch AND connectionId = :expectedCid'
    : 'attribute_exists(PK) AND expiresAt > :nowEpoch AND attribute_not_exists(connectionId)';

  const expressionValues: Record<string, unknown> = {
    ':cid': connectionId,
    ':status': 'CONNECTED',
    ':now': nowIso,
    ':nowEpoch': nowSec,
    ...(expectedOldCid ? { ':expectedCid': expectedOldCid } : {}),
  };

  const transactItems: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']> = [
    {
      Put: {
        TableName: deps.tableName,
        Item: connectionItem,
        ConditionExpression: 'attribute_not_exists(PK)',
      },
    },
    {
      Update: {
        TableName: deps.tableName,
        Key: partyKeys.player(partyId, userId),
        UpdateExpression: 'SET connectionId = :cid, connectionStatus = :status, updatedAt = :now',
        ConditionExpression: updateCondition,
        ExpressionAttributeValues: expressionValues,
      },
    },
  ];

  const replacedPrevious = Boolean(expectedOldCid && expectedOldCid !== connectionId);
  if (replacedPrevious && expectedOldCid) {
    transactItems.push({
      Delete: {
        TableName: deps.tableName,
        Key: partyKeys.connection(expectedOldCid),
      },
    });
  }

  try {
    await deps.ddb.send(new TransactWriteCommand({ TransactItems: transactItems }));
  } catch (err) {
    if ((err as { name?: string }).name === 'TransactionCanceledException') {
      // Atomic transaction rolled back: no CONN# record was created for the losing socket.
      console.warn(JSON.stringify({ event: 'ws_connect_conflict', partyId, userId, connectionId }));
      return wsResponse(409, { error: 'Concurrent connection update; please retry' });
    }
    throw err;
  }

  console.log(JSON.stringify({ event: 'ws_connected', partyId, userId, connectionId, replacedPrevious }));

  // Best-effort Management API actions (close superseded socket, notify existing players of lobby).
  if (deps.createSender && event.requestContext.domainName && event.requestContext.stage) {
    const sender = deps.createSender(
      managementEndpointFromContext(event.requestContext.domainName, event.requestContext.stage),
    );
    if (replacedPrevious && expectedOldCid && sender.deleteConnection) {
      try {
        await sender.deleteConnection(expectedOldCid);
      } catch (deleteErr) {
        console.warn(
          JSON.stringify({
            event: 'ws_reconnect_close_old_error',
            partyId,
            error: (deleteErr as Error).name,
          }),
        );
      }
    }

    try {
      const players = await queryPartyPlayers(deps.ddb, deps.tableName, partyId);
      const otherPlayers = players.filter((p) => p.connectionId && p.connectionId !== connectionId);
      if (otherPlayers.length > 0) {
        await broadcastToParty({
          players: otherPlayers,
          payload: formatLobbyMessage(
            players.map((p) => ({ userId: p.userId, connected: p.connectionStatus === 'CONNECTED' })),
          ),
          sender,
          ddb: deps.ddb,
          tableName: deps.tableName,
          nowIso,
        });
      }
    } catch (broadcastErr) {
      console.warn(
        JSON.stringify({ event: 'ws_connect_lobby_broadcast_error', partyId, error: (broadcastErr as Error).name }),
      );
    }
  }

  return wsResponse(200);
}

export const handler = async (event: WebsocketEventWithAuthorizer): Promise<APIGatewayProxyResultV2> => {
  try {
    return await handleConnect(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
      createSender: createConnectionSender,
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_connect_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to register WebSocket connection' });
  }
};
