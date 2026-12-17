import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { getDdbClient, partyKeys, requireTableName } from '../shared/dynamodb';
import { wsResponse } from '../shared/responses';
import type { ConnectionItem, PlayerItem } from '../shared/types';
import { isExpiredEpoch, validateId } from '../shared/validation';

export interface ConnectDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  now?: () => Date;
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

  const transactItems: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']> = [
    {
      Put: {
        TableName: deps.tableName,
        Item: connectionItem,
      },
    },
    {
      Update: {
        TableName: deps.tableName,
        Key: partyKeys.player(partyId, userId),
        UpdateExpression: 'SET connectionId = :cid, connectionStatus = :status, updatedAt = :now',
        ConditionExpression: 'attribute_exists(PK) AND expiresAt > :nowEpoch',
        ExpressionAttributeValues: {
          ':cid': connectionId,
          ':status': 'CONNECTED',
          ':now': nowIso,
          ':nowEpoch': nowSec,
        },
      },
    },
  ];

  const replacedPrevious = Boolean(player.connectionId && player.connectionId !== connectionId);
  if (replacedPrevious && player.connectionId) {
    transactItems.push({
      Delete: {
        TableName: deps.tableName,
        Key: partyKeys.connection(player.connectionId),
      },
    });
  }

  await deps.ddb.send(new TransactWriteCommand({ TransactItems: transactItems }));
  console.log(JSON.stringify({ event: 'ws_connected', partyId, userId, connectionId, replacedPrevious }));
  return wsResponse(200);
}

export const handler = async (event: WebsocketEventWithAuthorizer): Promise<APIGatewayProxyResultV2> => {
  try {
    return await handleConnect(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_connect_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to register WebSocket connection' });
  }
};
