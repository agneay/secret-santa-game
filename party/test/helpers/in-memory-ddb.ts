import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { vi } from 'vitest';

function condFail(name: string): Error {
  const err = new Error(`Condition failed (${name})`);
  err.name = name;
  return err;
}

function keyString(key: Record<string, unknown>, pkField: string, skField: string): string {
  return `${String(key[pkField])}|${String(key[skField])}`;
}

/**
 * Local in-memory DynamoDB DocumentClient mock for unit and mocked-integration tests.
 * Supports PartyState (PK/SK) and Leaderboard (groupId/userId) conditional writes,
 * transactions, atomic ADD, and Query filtering. Not a substitute for live AWS testing.
 */
export function createInMemoryDdb(options?: { pkField?: string; skField?: string; initial?: Record<string, Record<string, unknown>> }) {
  const pkField = options?.pkField ?? 'PK';
  const skField = options?.skField ?? 'SK';
  const store = new Map<string, Record<string, unknown>>(
    Object.entries(options?.initial ?? {}).map(([k, v]) => [k, { ...v }]),
  );

  function checkCondition(current: Record<string, unknown> | undefined, cond: string | undefined, vals: Record<string, unknown>): boolean {
    if (!cond) return true;
    if (cond.includes('attribute_not_exists(PK) OR expiresAt <= :nowEpoch')) {
      if (!current) return true;
      return typeof current.expiresAt === 'number' && current.expiresAt <= (vals[':nowEpoch'] as number);
    }
    if (cond.includes('attribute_not_exists(PK)') && current) return false;
    if (cond.includes('attribute_exists(PK)') && !current) return false;
    if (cond.includes('expiresAt > :nowEpoch')) {
      if (!current || typeof current.expiresAt !== 'number' || current.expiresAt <= (vals[':nowEpoch'] as number)) {
        return false;
      }
    }
    if (cond.includes('connectionStatus <> :connected') && current?.connectionStatus === vals[':connected']) {
      return false;
    }
    if (cond.includes('attribute_not_exists(connectionId)') && current?.connectionId !== undefined) {
      return false;
    }
    if (cond.includes('connectionId = :expectedCid') && current?.connectionId !== vals[':expectedCid']) {
      return false;
    }
    if (cond.includes('connectionId = :cid') && current?.connectionId !== vals[':cid']) {
      return false;
    }
    if (cond.includes('#status = :lobby OR #status = :completed')) {
      if (current?.status !== vals[':lobby'] && current?.status !== vals[':completed']) return false;
    } else {
      if (cond.includes('#status = :lobby') && current?.status !== vals[':lobby']) {
        return false;
      }
      if (cond.includes('#status = :running') && current?.status !== vals[':running']) {
        return false;
      }
      if (cond.includes('#status = :finalizing') && current?.status !== vals[':finalizing']) {
        return false;
      }
    }
    if (cond.includes('lastSeq < :seq') && current?.lastSeq !== undefined && (current.lastSeq as number) >= (vals[':seq'] as number)) {
      return false;
    }
    if (cond.includes('attribute_not_exists(lastTapAtMs)') && current?.lastTapAtMs !== undefined) {
      return false;
    }
    if (cond.includes('lastTapAtMs = :expectedTapAtMs') && current?.lastTapAtMs !== vals[':expectedTapAtMs']) {
      return false;
    }
    if (cond.includes('lastTapAtMs <= :minPrevTapMs') && current?.lastTapAtMs !== undefined && (current.lastTapAtMs as number) > (vals[':minPrevTapMs'] as number)) {
      return false;
    }
    if (cond.includes('lastBroadcastAtMs <= :cutoff') && current?.lastBroadcastAtMs !== undefined && (current.lastBroadcastAtMs as number) > (vals[':cutoff'] as number)) {
      return false;
    }
    return true;
  }

  function applyUpdate(current: Record<string, unknown>, expr: string, vals: Record<string, unknown>): Record<string, unknown> {
    const next = { ...current };
    const setMatch = /SET\s+(.+?)(?:\s+REMOVE|\s+ADD|$)/i.exec(expr);
    if (setMatch) {
      for (const assign of setMatch[1].split(',').map((s) => s.trim())) {
        const [lhs, rhs] = assign.split('=').map((s) => s.trim());
        const attr = lhs.startsWith('#') ? lhs.slice(1) : lhs;
        next[attr] = vals[rhs];
      }
    }
    const addMatch = /ADD\s+(\w+)\s+(:[\w]+)/i.exec(expr);
    if (addMatch) {
      const [, attr, valKey] = addMatch;
      next[attr] = (typeof next[attr] === 'number' ? (next[attr] as number) : 0) + (vals[valKey] as number);
    }
    const removeMatch = /REMOVE\s+(.+)$/i.exec(expr);
    if (removeMatch) {
      for (const attr of removeMatch[1].split(',').map((s) => s.trim())) {
        delete next[attr];
      }
    }
    return next;
  }

  const ddb = {
    send: vi.fn(async (cmd: unknown) => {
      if (cmd instanceof GetCommand) {
        const item = store.get(keyString(cmd.input.Key as Record<string, unknown>, pkField, skField));
        return { Item: item ? { ...item } : undefined };
      }

      if (cmd instanceof PutCommand) {
        const item = cmd.input.Item as Record<string, unknown>;
        const k = keyString(item, pkField, skField);
        const current = store.get(k);
        if (!checkCondition(current, cmd.input.ConditionExpression, (cmd.input.ExpressionAttributeValues ?? {}) as Record<string, unknown>)) {
          throw condFail('ConditionalCheckFailedException');
        }
        store.set(k, { ...item });
        return {};
      }

      if (cmd instanceof DeleteCommand) {
        store.delete(keyString(cmd.input.Key as Record<string, unknown>, pkField, skField));
        return {};
      }

      if (cmd instanceof UpdateCommand) {
        const k = keyString(cmd.input.Key as Record<string, unknown>, pkField, skField);
        const current = store.get(k);
        const vals = (cmd.input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
        if (!checkCondition(current, cmd.input.ConditionExpression, vals)) {
          throw condFail('ConditionalCheckFailedException');
        }
        store.set(k, applyUpdate(current ?? (cmd.input.Key as Record<string, unknown>), cmd.input.UpdateExpression!, vals));
        return {};
      }

      if (cmd instanceof QueryCommand) {
        const vals = (cmd.input.ExpressionAttributeValues ?? {}) as Record<string, unknown>;
        const items: Record<string, unknown>[] = [];
        for (const item of store.values()) {
          if (pkField === 'PK' && item.PK === vals[':pk']) {
            if (!vals[':prefix'] || String(item.SK).startsWith(String(vals[':prefix']))) {
              items.push({ ...item });
            }
          } else if (pkField === 'groupId' && item.groupId === vals[':gid']) {
            items.push({ ...item });
          }
        }
        return { Items: items };
      }

      if (cmd instanceof TransactWriteCommand) {
        const txItems = cmd.input.TransactItems ?? [];
        for (const tx of txItems) {
          if (tx.Put) {
            const item = tx.Put.Item as Record<string, unknown>;
            const current = store.get(keyString(item, pkField, skField));
            if (!checkCondition(current, tx.Put.ConditionExpression, (tx.Put.ExpressionAttributeValues ?? {}) as Record<string, unknown>)) {
              throw condFail('TransactionCanceledException');
            }
          } else if (tx.Update) {
            const current = store.get(keyString(tx.Update.Key as Record<string, unknown>, pkField, skField));
            if (!checkCondition(current, tx.Update.ConditionExpression, (tx.Update.ExpressionAttributeValues ?? {}) as Record<string, unknown>)) {
              throw condFail('TransactionCanceledException');
            }
          }
        }
        for (const tx of txItems) {
          if (tx.Put?.Item) {
            const item = tx.Put.Item as Record<string, unknown>;
            store.set(keyString(item, pkField, skField), { ...item });
          } else if (tx.Update) {
            const k = keyString(tx.Update.Key as Record<string, unknown>, pkField, skField);
            const current = store.get(k)!;
            store.set(
              k,
              applyUpdate(current, tx.Update.UpdateExpression!, (tx.Update.ExpressionAttributeValues ?? {}) as Record<string, unknown>),
            );
          } else if (tx.Delete) {
            store.delete(keyString(tx.Delete.Key as Record<string, unknown>, pkField, skField));
          }
        }
        return {};
      }
      return {};
    }),
  } as unknown as DynamoDBDocumentClient;

  return { ddb, store };
}
