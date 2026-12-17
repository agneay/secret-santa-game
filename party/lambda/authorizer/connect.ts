import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type {
  APIGatewayAuthorizerResult,
  APIGatewayRequestAuthorizerEvent,
} from 'aws-lambda';
import { getDdbClient, partyKeys, requireTableName } from '../shared/dynamodb';
import type { PartyMetaItem, PlayerItem } from '../shared/types';
import { isExpiredEpoch, validateId } from '../shared/validation';
import { assertValidRawToken, verifyJoinToken } from '../utils/token-hash';

export interface AuthorizerDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  nowSeconds?: () => number;
}

function policy(
  principalId: string,
  effect: 'Allow' | 'Deny',
  resource: string,
  context?: Record<string, string>,
): APIGatewayAuthorizerResult {
  return {
    principalId,
    policyDocument: {
      Version: '2012-10-17',
      Statement: [{ Action: 'execute-api:Invoke', Effect: effect, Resource: resource }],
    },
    ...(context ? { context } : {}),
  };
}

export async function authorizeConnect(
  event: APIGatewayRequestAuthorizerEvent,
  deps: AuthorizerDeps,
): Promise<APIGatewayAuthorizerResult> {
  const methodArn = event.methodArn;
  const nowSec = (deps.nowSeconds ?? (() => Math.floor(Date.now() / 1000)))();

  let partyId: string;
  try {
    partyId = validateId(event.queryStringParameters?.party, 'party');
  } catch {
    console.warn(JSON.stringify({ event: 'ws_auth_denied', reason: 'invalid_party' }));
    return policy('unauthorized', 'Deny', methodArn);
  }

  let rawToken: string;
  try {
    rawToken = assertValidRawToken(event.queryStringParameters?.token);
  } catch {
    // Never log raw query strings or raw tokens.
    console.warn(JSON.stringify({ event: 'ws_auth_denied', reason: 'invalid_token_format', partyId }));
    return policy('unauthorized', 'Deny', methodArn);
  }

  const metaRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.partyMeta(partyId),
      ConsistentRead: true,
    }),
  );
  const meta = metaRes.Item as PartyMetaItem | undefined;
  if (!meta) {
    console.warn(JSON.stringify({ event: 'ws_auth_denied', reason: 'party_not_found', partyId }));
    return policy('unauthorized', 'Deny', methodArn);
  }
  if (isExpiredEpoch(meta.expiresAt, nowSec)) {
    console.warn(JSON.stringify({ event: 'ws_auth_denied', reason: 'party_expired', partyId }));
    return policy('unauthorized', 'Deny', methodArn);
  }

  const players: PlayerItem[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const playersRes = await deps.ddb.send(
      new QueryCommand({
        TableName: deps.tableName,
        KeyConditionExpression: 'PK = :pk AND begins_with(SK, :prefix)',
        ExpressionAttributeValues: {
          ':pk': `PARTY#${partyId}`,
          ':prefix': 'PLAYER#',
        },
        ConsistentRead: true,
        ExclusiveStartKey: startKey,
      }),
    );
    players.push(...((playersRes.Items ?? []) as PlayerItem[]));
    startKey = playersRes.LastEvaluatedKey;
  } while (startKey);
  const matched = players.find(
    (p) => !isExpiredEpoch(p.expiresAt, nowSec) && verifyJoinToken(rawToken, p.tokenHash),
  );

  if (!matched) {
    console.warn(JSON.stringify({ event: 'ws_auth_denied', reason: 'token_rejected', partyId }));
    return policy('unauthorized', 'Deny', methodArn);
  }

  console.log(JSON.stringify({ event: 'ws_auth_allowed', partyId, userId: matched.userId }));
  return policy(matched.userId, 'Allow', methodArn, {
    partyId: meta.partyId,
    groupId: meta.groupId,
    userId: matched.userId,
    expiresAt: String(meta.expiresAt),
  });
}

export const handler = async (
  event: APIGatewayRequestAuthorizerEvent,
): Promise<APIGatewayAuthorizerResult> => {
  try {
    return await authorizeConnect(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_auth_error', error: (err as Error).name }));
    return policy('unauthorized', 'Deny', event.methodArn);
  }
};
