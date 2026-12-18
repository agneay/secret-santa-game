import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { DeleteCommand, GetCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { cleanupStaleConnection } from '../shared/connection-cleanup';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import { formatCountdownMessage, formatErrorMessage, wsResponse } from '../shared/responses';
import type { ConnectionItem, PartyMetaItem, PlayerItem } from '../shared/types';
import { isExpiredEpoch, parseStartPayload, ValidationError } from '../shared/validation';
import { broadcastToParty } from '../utils/broadcast';
import {
  type ConnectionSender,
  createConnectionSender,
  managementEndpointFromContext,
} from '../utils/websocket-management';

export const COUNTDOWN_SECONDS = 5;
export const ROUND_DURATION_SECONDS = 60;
export const MIN_PLAYERS_TO_START = 2;

export interface StartRoundTimerInput {
  gameSessionId: string;
  partyId: string;
  groupId: string;
  round: number;
  endsAt: string;
  executionName: string;
}

export interface StartDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  createSender: (endpoint: string) => ConnectionSender;
  startTimer: (input: StartRoundTimerInput) => Promise<string | undefined>;
  now?: () => Date;
}

async function sendErrorFrame(
  sender: ConnectionSender,
  deps: Pick<StartDeps, 'ddb' | 'tableName'>,
  conn: ConnectionItem,
  code: string,
  message: string,
  nowIso: string,
): Promise<boolean> {
  const delivery = await sender.postToConnection(conn.connectionId, formatErrorMessage(code, message));
  if (delivery === 'gone') {
    await cleanupStaleConnection(
      deps.ddb,
      deps.tableName,
      { connectionId: conn.connectionId, partyId: conn.partyId, userId: conn.userId },
      nowIso,
    );
    return false;
  }
  return true;
}

export async function handleStart(
  event: APIGatewayProxyWebsocketEventV2,
  deps: StartDeps,
): Promise<APIGatewayProxyResultV2> {
  const { connectionId, domainName, stage } = event.requestContext;
  if (!connectionId || !domainName || !stage) {
    return wsResponse(400, { error: 'Missing WebSocket request context' });
  }

  const nowDate = (deps.now ?? (() => new Date()))();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const nowSec = Math.floor(nowMs / 1000);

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

  const callerRes = await deps.ddb.send(
    new GetCommand({
      TableName: deps.tableName,
      Key: partyKeys.player(conn.partyId, conn.userId),
      ConsistentRead: true,
    }),
  );
  const caller = callerRes.Item as PlayerItem | undefined;
  if (!caller || isExpiredEpoch(caller.expiresAt, nowSec) || caller.connectionId !== connectionId) {
    await deps.ddb.send(new DeleteCommand({ TableName: deps.tableName, Key: partyKeys.connection(connectionId) }));
    return wsResponse(403, { error: 'Connection is no longer active' });
  }

  const sender = deps.createSender(managementEndpointFromContext(domainName, stage));

  try {
    parseStartPayload(event.body);
  } catch (err) {
    if (err instanceof ValidationError) {
      const alive = await sendErrorFrame(sender, deps, conn, err.code, err.message, nowIso);
      return alive ? wsResponse(400, { error: err.message }) : wsResponse(410, { error: 'Connection gone' });
    }
    throw err;
  }

  const [metaRes, players] = await Promise.all([
    deps.ddb.send(
      new GetCommand({
        TableName: deps.tableName,
        Key: partyKeys.partyMeta(conn.partyId),
        ConsistentRead: true,
      }),
    ),
    queryPartyPlayers(deps.ddb, deps.tableName, conn.partyId),
  ]);
  const meta = metaRes.Item as PartyMetaItem | undefined;
  if (!meta || isExpiredEpoch(meta.expiresAt, nowSec)) {
    await sendErrorFrame(sender, deps, conn, 'PARTY_EXPIRED', 'Party session has expired', nowIso);
    return wsResponse(410, { error: 'Party expired' });
  }

  if (meta.status !== 'LOBBY' && meta.status !== 'COMPLETED') {
    await sendErrorFrame(
      sender,
      deps,
      conn,
      'ROUND_ALREADY_STARTED',
      `Cannot start round while party is ${meta.status}`,
      nowIso,
    );
    return wsResponse(409, { error: 'Round already started or finalizing' });
  }

  const connectedPlayers = players.filter(
    (p) => p.connectionStatus === 'CONNECTED' && typeof p.connectionId === 'string' && p.connectionId.length > 0,
  );
  if (connectedPlayers.length < MIN_PLAYERS_TO_START) {
    await sendErrorFrame(
      sender,
      deps,
      conn,
      'NOT_ENOUGH_PLAYERS',
      `At least ${MIN_PLAYERS_TO_START} connected players are required to start`,
      nowIso,
    );
    return wsResponse(409, { error: 'Not enough connected players' });
  }

  const isReplay = meta.status === 'COMPLETED';
  const round = (meta.round ?? 0) + 1;
  const startsAtMs = nowMs + COUNTDOWN_SECONDS * 1000;
  const endsAtMs = startsAtMs + ROUND_DURATION_SECONDS * 1000;
  const startsAt = new Date(startsAtMs).toISOString();
  const endsAt = new Date(endsAtMs).toISOString();

  const metaUpdate = {
    TableName: deps.tableName,
    Key: partyKeys.partyMeta(conn.partyId),
    UpdateExpression:
      'SET #status = :running, #round = :round, startsAt = :startsAt, endsAt = :endsAt, ' +
      'startsAtEpochMs = :startsAtMs, endsAtEpochMs = :endsAtMs, lastBroadcastAtMs = :zero, ' +
      'finalizeAttempts = :zero, updatedAt = :nowIso ' +
      'REMOVE winnerId, finalizedAt, timerExecutionArn, resultsBroadcastAt, resultsBroadcastSummary, finalizeError, finalizeFailedAt',
    ConditionExpression: 'attribute_exists(PK) AND (#status = :lobby OR #status = :completed) AND expiresAt > :nowEpoch',
    ExpressionAttributeNames: {
      '#status': 'status',
      '#round': 'round',
    },
    ExpressionAttributeValues: {
      ':running': 'RUNNING',
      ':lobby': 'LOBBY',
      ':completed': 'COMPLETED',
      ':round': round,
      ':startsAt': startsAt,
      ':endsAt': endsAt,
      ':startsAtMs': startsAtMs,
      ':endsAtMs': endsAtMs,
      ':zero': 0,
      ':nowIso': nowIso,
      ':nowEpoch': nowSec,
    },
  };

  try {
    if (isReplay) {
      await deps.ddb.send(
        new TransactWriteCommand({
          TransactItems: [
            { Update: metaUpdate },
            ...players.map((p) => ({
              Update: {
                TableName: deps.tableName,
                Key: partyKeys.player(conn.partyId, p.userId),
                UpdateExpression: 'SET score = :zero, updatedAt = :nowIso REMOVE lastSeq, lastTapAtMs, tapTokens, badges',
                ConditionExpression: 'attribute_exists(PK)',
                ExpressionAttributeValues: {
                  ':zero': 0,
                  ':nowIso': nowIso,
                },
              },
            })),
          ],
        }),
      );
    } else {
      await deps.ddb.send(new UpdateCommand(metaUpdate));
    }
  } catch (err) {
    const errName = (err as { name?: string }).name;
    if (errName === 'ConditionalCheckFailedException' || errName === 'TransactionCanceledException') {
      await sendErrorFrame(sender, deps, conn, 'ROUND_ALREADY_STARTED', 'Round has already been started', nowIso);
      return wsResponse(409, { error: 'Round already started' });
    }
    throw err;
  }

  // Deterministic execution name tied to partyId + round + startsAtMs prevents duplicate Step Functions
  // executions for the same start transition, while monotonic `round` + `endsAt` ensure an orphaned
  // execution from a timed-out StartExecution cannot finalize a later round.
  const executionName = `${conn.partyId}-r${round}-${startsAtMs}`.slice(0, 80);
  try {
    const executionArn = await deps.startTimer({
      gameSessionId: conn.partyId,
      partyId: conn.partyId,
      groupId: meta.groupId,
      round,
      endsAt,
      executionName,
    });
    if (executionArn) {
      await deps.ddb.send(
        new UpdateCommand({
          TableName: deps.tableName,
          Key: partyKeys.partyMeta(conn.partyId),
          UpdateExpression: 'SET timerExecutionArn = :arn',
          ConditionExpression: '#status = :running AND #round = :round AND endsAt = :endsAt',
          ExpressionAttributeNames: { '#status': 'status', '#round': 'round' },
          ExpressionAttributeValues: {
            ':arn': executionArn,
            ':running': 'RUNNING',
            ':round': round,
            ':endsAt': endsAt,
          },
        }),
      );
    }
  } catch (err) {
    if ((err as { name?: string }).name === 'ExecutionAlreadyExists') {
      console.warn(JSON.stringify({ event: 'ws_start_timer_already_exists', partyId: conn.partyId, round }));
    } else {
      // Roll back to LOBBY while preserving incremented #round so any server-side orphaned SFN timer
      // created before an ambiguous client timeout will see round !== meta.round and skip safely.
      try {
        await deps.ddb.send(
          new UpdateCommand({
            TableName: deps.tableName,
            Key: partyKeys.partyMeta(conn.partyId),
            UpdateExpression:
              'SET #status = :lobby, updatedAt = :nowIso REMOVE startsAt, endsAt, startsAtEpochMs, endsAtEpochMs, timerExecutionArn',
            ConditionExpression: '#status = :running AND #round = :round AND endsAt = :endsAt',
            ExpressionAttributeNames: { '#status': 'status', '#round': 'round' },
            ExpressionAttributeValues: {
              ':lobby': 'LOBBY',
              ':running': 'RUNNING',
              ':round': round,
              ':endsAt': endsAt,
              ':nowIso': nowIso,
            },
          }),
        );
      } catch {
        // Ignore rollback failure if state already moved.
      }
      console.error(JSON.stringify({ event: 'ws_start_timer_failed', partyId: conn.partyId, error: (err as Error).name }));
      await sendErrorFrame(sender, deps, conn, 'TIMER_START_FAILED', 'Failed to start round timer', nowIso);
      return wsResponse(502, { error: 'Failed to start round timer' });
    }
  }

  const broadcast = await broadcastToParty({
    players,
    payload: formatCountdownMessage(round, startsAt, endsAt, nowIso),
    sender,
    ddb: deps.ddb,
    tableName: deps.tableName,
    nowIso,
  });

  console.log(
    JSON.stringify({
      event: 'party_started',
      partyId: conn.partyId,
      groupId: meta.groupId,
      round,
      connectedPlayers: connectedPlayers.length,
      sent: broadcast.sent,
    }),
  );

  return wsResponse(200);
}

let cachedSfn: SFNClient | undefined;
function getSfnClient(): SFNClient {
  if (!cachedSfn) cachedSfn = new SFNClient({});
  return cachedSfn;
}

export const handler = async (event: APIGatewayProxyWebsocketEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    const stateMachineArn = process.env.ROUND_TIMER_STATE_MACHINE_ARN?.trim();
    if (!stateMachineArn) {
      throw new Error('Missing required environment variable ROUND_TIMER_STATE_MACHINE_ARN');
    }
    return await handleStart(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
      createSender: createConnectionSender,
      startTimer: async (input) => {
        const out = await getSfnClient().send(
          new StartExecutionCommand({
            stateMachineArn,
            name: input.executionName,
            input: JSON.stringify({
              gameSessionId: input.gameSessionId,
              partyId: input.partyId,
              groupId: input.groupId,
              round: input.round,
              endsAt: input.endsAt,
            }),
          }),
        );
        return out.executionArn;
      },
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_start_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to start party round' });
  }
};
