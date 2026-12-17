import { DeleteCommand, GetCommand } from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from 'aws-lambda';
import { calculatePartyResults } from '../game/scoring';
import { cleanupStaleConnection } from '../shared/connection-cleanup';
import { getDdbClient, partyKeys, queryPartyPlayers, requireTableName } from '../shared/dynamodb';
import {
  formatCountdownMessage,
  formatErrorMessage,
  formatLobbyMessage,
  formatProgressMessage,
  formatResultsMessage,
  wsResponse,
} from '../shared/responses';
import type { ConnectionItem, PartyMetaItem, PlayerItem } from '../shared/types';
import { isExpiredEpoch, parseSyncPayload, ValidationError } from '../shared/validation';
import {
  type ConnectionSender,
  createConnectionSender,
  managementEndpointFromContext,
} from '../utils/websocket-management';

export interface SyncDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  createSender: (endpoint: string) => ConnectionSender;
  now?: () => Date;
}

async function sendDirectOrCleanup(
  sender: ConnectionSender,
  deps: Pick<SyncDeps, 'ddb' | 'tableName'>,
  conn: ConnectionItem,
  payload: unknown,
  nowIso: string,
): Promise<boolean> {
  const delivery = await sender.postToConnection(conn.connectionId, payload);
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

export async function handleSync(
  event: APIGatewayProxyWebsocketEventV2,
  deps: SyncDeps,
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
    parseSyncPayload(event.body);
  } catch (err) {
    if (err instanceof ValidationError) {
      const alive = await sendDirectOrCleanup(
        sender,
        deps,
        conn,
        formatErrorMessage(err.code, err.message),
        nowIso,
      );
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
    await sendDirectOrCleanup(
      sender,
      deps,
      conn,
      formatErrorMessage('PARTY_EXPIRED', 'Party session has expired'),
      nowIso,
    );
    return wsResponse(410, { error: 'Party expired' });
  }

  const lobbyPayload = formatLobbyMessage(
    players.map((p) => ({ userId: p.userId, connected: p.connectionStatus === 'CONNECTED' })),
  );
  if (!(await sendDirectOrCleanup(sender, deps, conn, lobbyPayload, nowIso))) {
    return wsResponse(410, { error: 'Connection gone' });
  }

  if (meta.status === 'RUNNING' && typeof meta.startsAt === 'string' && typeof meta.endsAt === 'string') {
    const round = meta.round ?? 1;
    const countdownAlive = await sendDirectOrCleanup(
      sender,
      deps,
      conn,
      formatCountdownMessage(round, meta.startsAt, meta.endsAt, nowIso),
      nowIso,
    );
    if (!countdownAlive) return wsResponse(410, { error: 'Connection gone' });

    const scores: Record<string, number> = {};
    for (const p of players) {
      scores[p.userId] = typeof p.score === 'number' ? p.score : 0;
    }
    const progressAlive = await sendDirectOrCleanup(
      sender,
      deps,
      conn,
      formatProgressMessage(round, scores, nowIso),
      nowIso,
    );
    if (!progressAlive) return wsResponse(410, { error: 'Connection gone' });
  } else if (meta.status === 'COMPLETED') {
    const ranked = calculatePartyResults(players);
    const resultsAlive = await sendDirectOrCleanup(
      sender,
      deps,
      conn,
      formatResultsMessage(meta.round ?? 1, ranked.entries, meta.winnerId ?? ranked.winner, nowIso),
      nowIso,
    );
    if (!resultsAlive) return wsResponse(410, { error: 'Connection gone' });
  }

  return wsResponse(200);
}

export const handler = async (event: APIGatewayProxyWebsocketEventV2): Promise<APIGatewayProxyResultV2> => {
  try {
    return await handleSync(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('PARTY_STATE_TABLE'),
      createSender: createConnectionSender,
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'ws_sync_error', error: (err as Error).name }));
    return wsResponse(500, { error: 'Failed to sync party state' });
  }
};
