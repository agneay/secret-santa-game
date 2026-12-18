import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { vi } from 'vitest';
import { createRawInMemoryDdb } from './in-memory-ddb-core';

/**
 * Vitest-spied wrapper around createRawInMemoryDdb so unit tests can assert
 * on `ddb.send` calls while scripts outside Vitest can use `in-memory-ddb-core`.
 */
export function createInMemoryDdb(options?: {
  pkField?: string;
  skField?: string;
  initial?: Record<string, Record<string, unknown>>;
}) {
  const { ddb: rawDdb, store } = createRawInMemoryDdb(options);
  const rawSend = rawDdb.send.bind(rawDdb);
  const ddb = {
    send: vi.fn((cmd: unknown) => rawSend(cmd as never)),
  } as unknown as DynamoDBDocumentClient;
  return { ddb, store };
}
