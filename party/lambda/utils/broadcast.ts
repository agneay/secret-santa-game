import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { cleanupStaleConnection } from '../shared/connection-cleanup';
import type { PlayerItem } from '../shared/types';
import type { ConnectionSender } from './websocket-management';

export interface BroadcastParams {
  players: PlayerItem[];
  payload: unknown;
  sender: ConnectionSender;
  ddb: DynamoDBDocumentClient;
  tableName: string;
  nowIso: string;
  concurrency?: number;
}

export interface BroadcastSummary {
  total: number;
  sent: number;
  gone: number;
  failed: number;
}

/**
 * Broadcasts a WebSocket message to all active CONNECTED players in a party
 * using a bounded worker pool. Cleans up GoneException sockets safely without
 * blocking delivery to other connected players.
 */
export async function broadcastToParty(params: BroadcastParams): Promise<BroadcastSummary> {
  const targets = params.players.filter(
    (p): p is PlayerItem & { connectionId: string } =>
      p.connectionStatus === 'CONNECTED' && typeof p.connectionId === 'string' && p.connectionId.length > 0,
  );

  if (targets.length === 0) {
    return { total: 0, sent: 0, gone: 0, failed: 0 };
  }

  const limit = Math.max(1, Math.min(params.concurrency ?? 4, targets.length));
  let cursor = 0;
  let sent = 0;
  let gone = 0;
  let failed = 0;

  async function worker(): Promise<void> {
    while (cursor < targets.length) {
      const idx = cursor++;
      const target = targets[idx];
      try {
        const outcome = await params.sender.postToConnection(target.connectionId, params.payload);
        if (outcome === 'sent') {
          sent++;
        } else {
          gone++;
          try {
            await cleanupStaleConnection(
              params.ddb,
              params.tableName,
              { connectionId: target.connectionId, partyId: target.partyId, userId: target.userId },
              params.nowIso,
            );
          } catch (cleanupErr) {
            console.error(
              JSON.stringify({
                event: 'ws_cleanup_error',
                partyId: target.partyId,
                userId: target.userId,
                connectionId: target.connectionId,
                error: (cleanupErr as Error).name,
              }),
            );
          }
        }
      } catch (err) {
        failed++;
        console.error(
          JSON.stringify({
            event: 'ws_broadcast_failed',
            partyId: target.partyId,
            userId: target.userId,
            connectionId: target.connectionId,
            error: (err as Error).name,
          }),
        );
      }
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return { total: targets.length, sent, gone, failed };
}
