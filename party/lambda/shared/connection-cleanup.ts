import { DeleteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { partyKeys } from './dynamodb';

export interface StaleConnectionTarget {
  connectionId: string;
  partyId: string;
  userId: string;
}

/**
 * Removes a connection record and conditionally marks the player DISCONNECTED
 * only if PLAYER#<userId>.connectionId still points to this exact connectionId.
 * A newer active reconnect is never cleared.
 */
export async function cleanupStaleConnection(
  ddb: DynamoDBDocumentClient,
  tableName: string,
  target: StaleConnectionTarget,
  nowIso: string,
): Promise<void> {
  await ddb.send(
    new DeleteCommand({
      TableName: tableName,
      Key: partyKeys.connection(target.connectionId),
    }),
  );

  try {
    await ddb.send(
      new UpdateCommand({
        TableName: tableName,
        Key: partyKeys.player(target.partyId, target.userId),
        UpdateExpression: 'SET connectionStatus = :status, updatedAt = :now REMOVE connectionId',
        ConditionExpression: 'attribute_exists(PK) AND connectionId = :cid',
        ExpressionAttributeValues: {
          ':status': 'DISCONNECTED',
          ':now': nowIso,
          ':cid': target.connectionId,
        },
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name !== 'ConditionalCheckFailedException') {
      throw err;
    }
    // Player record expired or already reconnected with a newer connectionId; leave it intact.
  }
}
