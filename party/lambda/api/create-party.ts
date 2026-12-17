import { randomBytes } from 'node:crypto';
import { GetCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, LambdaFunctionURLEvent } from 'aws-lambda';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import { httpJson } from '../shared/responses';
import type { GroupPartyItem, PartyMetaItem, PlayerItem } from '../shared/types';
import { isExpiredEpoch, parseCreatePartyRequest, ValidationError } from '../shared/validation';
import { generateJoinToken, hashJoinToken } from '../utils/token-hash';

export const PARTY_TTL_SECONDS = 4 * 3600;

export interface CreatePartyDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  wsEndpoint: string;
  mock?: boolean;
  now?: () => Date;
  generatePartyId?: () => string;
  generateToken?: () => string;
}

export interface CreatePartyResponse {
  gameSessionId: string;
  endpoint: string;
  expiresAt: string;
  playerSessionIds: Record<string, string>;
}

function samePlayerSet(existing: PlayerItem[], requestedIds: string[]): boolean {
  if (existing.length !== requestedIds.length) return false;
  const set = new Set(existing.map((p) => p.userId));
  return requestedIds.every((id) => set.has(id));
}

export async function handleCreateParty(
  event: LambdaFunctionURLEvent,
  deps: CreatePartyDeps,
): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext.http.method.toUpperCase();
  const normPath = event.rawPath.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  if (method !== 'POST' || (normPath !== '/' && normPath !== '/party')) {
    return httpJson(404, { error: 'Not found. Use POST /party' });
  }

  const rawBody = event.body
    ? event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body
    : '';

  let parsedJson: unknown;
  try {
    parsedJson = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    return httpJson(400, { error: 'Body must be valid JSON', code: 'INVALID_JSON' });
  }

  let req: ReturnType<typeof parseCreatePartyRequest>;
  try {
    req = parseCreatePartyRequest(parsedJson);
  } catch (err) {
    if (err instanceof ValidationError) {
      return httpJson(400, { error: err.message, code: err.code });
    }
    throw err;
  }

  const nowDate = (deps.now ?? (() => new Date()))();
  const nowIso = nowDate.toISOString();
  const nowSec = Math.floor(nowDate.getTime() / 1000);
  const expiresAt = nowSec + PARTY_TTL_SECONDS;
  const expiresAtIso = new Date(expiresAt * 1000).toISOString();
  const endpoint = deps.wsEndpoint.trim().replace(/\/+$/, '');
  const makeToken = deps.generateToken ?? (() => generateJoinToken());

  if (deps.mock) {
    const playerSessionIds: Record<string, string> = {};
    for (const userId of req.playerIds) {
      playerSessionIds[userId] = makeToken();
    }
    const resp: CreatePartyResponse = {
      gameSessionId: `pty-mock-${req.groupId}`,
      endpoint,
      expiresAt: expiresAtIso,
      playerSessionIds,
    };
    return httpJson(200, resp);
  }

  // Check if an open party already exists for this groupId.
  const groupRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.groupParty(req.groupId),
      ConsistentRead: true,
    }),
  );
  const existingGroup = groupRes.Item as GroupPartyItem | undefined;

  if (existingGroup && !isExpiredEpoch(existingGroup.expiresAt, nowSec)) {
    const [metaRes, existingPlayers] = await Promise.all([
      deps.ddb.send(
        new GetCommand({
          TableName: deps.tableName,
          Key: partyKeys.partyMeta(existingGroup.partyId),
          ConsistentRead: true,
        }),
      ),
      queryPartyPlayers(deps.ddb, deps.tableName, existingGroup.partyId),
    ]);
    const meta = metaRes.Item as PartyMetaItem | undefined;
    if (meta && !isExpiredEpoch(meta.expiresAt, nowSec)) {
      if (meta.status !== 'LOBBY') {
        return httpJson(409, {
          error: `Party is already ${meta.status} for this group`,
          code: 'PARTY_ALREADY_ACTIVE',
        });
      }
      if (!samePlayerSet(existingPlayers, req.playerIds)) {
        return httpJson(409, {
          error: 'An open party already exists for this group with different players',
          code: 'PLAYER_LIST_MISMATCH',
        });
      }
      if (existingPlayers.some((p) => p.connectionStatus === 'CONNECTED')) {
        return httpJson(409, {
          error: 'Players have already connected to this party',
          code: 'PARTY_ALREADY_JOINED',
        });
      }

      // Idempotent retry in LOBBY before any player joins: reuse partyId, rotate fresh tokens safely.
      const playerSessionIds: Record<string, string> = {};
      const rotateItems = req.playerIds.map((userId) => {
        const rawToken = makeToken();
        playerSessionIds[userId] = rawToken;
        return {
          Update: {
            TableName: deps.tableName,
            Key: partyKeys.player(meta.partyId, userId),
            UpdateExpression: 'SET tokenHash = :th, updatedAt = :now',
            ConditionExpression: 'attribute_exists(PK) AND connectionStatus <> :connected AND expiresAt > :nowEpoch',
            ExpressionAttributeValues: {
              ':th': hashJoinToken(rawToken),
              ':now': nowIso,
              ':connected': 'CONNECTED',
              ':nowEpoch': nowSec,
            },
          },
        };
      });

      try {
        await deps.ddb.send(new TransactWriteCommand({ TransactItems: rotateItems }));
      } catch (err) {
        if ((err as { name?: string }).name === 'TransactionCanceledException') {
          return httpJson(409, { error: 'Party state changed concurrently; retry request', code: 'CONFLICT' });
        }
        throw err;
      }

      console.log(
        JSON.stringify({
          event: 'party_reused',
          groupId: req.groupId,
          partyId: meta.partyId,
          players: req.playerIds.length,
        }),
      );
      return httpJson(200, {
        gameSessionId: meta.partyId,
        endpoint,
        expiresAt: new Date(meta.expiresAt * 1000).toISOString(),
        playerSessionIds,
      } satisfies CreatePartyResponse);
    }
  }

  const partyId = (deps.generatePartyId ?? (() => `pty-${randomBytes(8).toString('hex')}`))();
  const groupItem: GroupPartyItem = {
    ...partyKeys.groupParty(req.groupId),
    groupId: req.groupId,
    partyId,
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt,
  };
  const metaItem: PartyMetaItem = {
    ...partyKeys.partyMeta(partyId),
    partyId,
    groupId: req.groupId,
    status: 'LOBBY',
    round: 0,
    lastBroadcastAtMs: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt,
  };

  const playerSessionIds: Record<string, string> = {};
  const playerItems: PlayerItem[] = req.playerIds.map((userId) => {
    const rawToken = makeToken();
    playerSessionIds[userId] = rawToken;
    return {
      ...partyKeys.player(partyId, userId),
      partyId,
      groupId: req.groupId,
      userId,
      tokenHash: hashJoinToken(rawToken),
      connectionStatus: 'PENDING',
      score: 0,
      lastSeq: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
    };
  });

  try {
    await deps.ddb.send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: deps.tableName,
              Item: groupItem,
              ConditionExpression: 'attribute_not_exists(PK) OR expiresAt <= :nowEpoch',
              ExpressionAttributeValues: { ':nowEpoch': nowSec },
            },
          },
          {
            Put: {
              TableName: deps.tableName,
              Item: metaItem,
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          },
          ...playerItems.map((Item) => ({
            Put: {
              TableName: deps.tableName,
              Item,
              ConditionExpression: 'attribute_not_exists(PK)',
            },
          })),
        ],
      }),
    );
  } catch (err) {
    if ((err as { name?: string }).name === 'TransactionCanceledException') {
      console.warn(JSON.stringify({ event: 'party_create_conflict', groupId: req.groupId }));
      return httpJson(409, { error: 'Concurrent party creation conflict; please retry', code: 'CONFLICT' });
    }
    throw err;
  }

  // Never log playerSessionIds or raw tokens.
  console.log(
    JSON.stringify({
      event: 'party_created',
      groupId: req.groupId,
      partyId,
      players: req.playerIds.length,
    }),
  );

  return httpJson(200, {
    gameSessionId: partyId,
    endpoint,
    expiresAt: expiresAtIso,
    playerSessionIds,
  } satisfies CreatePartyResponse);
}

export const handler = async (event: LambdaFunctionURLEvent): Promise<APIGatewayProxyResultV2> => {
  try {
    const wsEndpoint = process.env.PARTY_WS_ENDPOINT?.trim();
    if (!wsEndpoint) {
      throw new Error('Missing required environment variable PARTY_WS_ENDPOINT');
    }
    return await handleCreateParty(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
      wsEndpoint,
      mock: process.env.MOCK === 'true',
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'party_api_error', error: (err as Error).name }));
    return httpJson(502, { error: 'Failed to create party session' });
  }
};
