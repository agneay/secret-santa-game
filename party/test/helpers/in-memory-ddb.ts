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

function ddbErr(name: string, message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

function keyString(key: Record<string, unknown>, pkField: string, skField: string): string {
  return `${String(key[pkField])}|${String(key[skField])}`;
}

type Token =
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }
  | { type: 'op'; value: '=' | '<>' | '<=' | '>=' | '<' | '>' }
  | { type: 'kw'; value: 'AND' | 'OR' | 'ATTRIBUTE_EXISTS' | 'ATTRIBUTE_NOT_EXISTS' }
  | { type: 'val'; value: string }
  | { type: 'name'; value: string };

function tokenizeCondition(cond: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < cond.length) {
    const ch = cond[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    const two = cond.slice(i, i + 2);
    if (two === '<>' || two === '<=' || two === '>=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if (ch === '=' || ch === '<' || ch === '>') {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === ':') {
      const m = /^:[A-Za-z0-9_]+/.exec(cond.slice(i));
      if (!m) throw ddbErr('ValidationException', `Invalid expression value token near: ${cond.slice(i)}`);
      tokens.push({ type: 'val', value: m[0] });
      i += m[0].length;
      continue;
    }
    const ident = /^[#A-Za-z0-9_]+/.exec(cond.slice(i));
    if (!ident) {
      throw ddbErr('ValidationException', `Unexpected character in ConditionExpression near: ${cond.slice(i)}`);
    }
    const word = ident[0];
    const upper = word.toUpperCase();
    if (upper === 'AND' || upper === 'OR' || upper === 'ATTRIBUTE_EXISTS' || upper === 'ATTRIBUTE_NOT_EXISTS') {
      tokens.push({ type: 'kw', value: upper });
    } else {
      tokens.push({ type: 'name', value: word });
    }
    i += word.length;
  }
  return tokens;
}

function resolveAttrName(
  raw: string,
  names?: Record<string, string>,
): string {
  if (!raw.startsWith('#')) return raw;
  const resolved = names?.[raw];
  if (!resolved) {
    throw ddbErr('ValidationException', `Missing ExpressionAttributeNames entry for ${raw}`);
  }
  return resolved;
}

function resolveVal(
  raw: string,
  vals?: Record<string, unknown>,
): unknown {
  if (!vals || !(raw in vals)) {
    throw ddbErr('ValidationException', `Missing ExpressionAttributeValues entry for ${raw}`);
  }
  return vals[raw];
}

function evaluateConditionExpression(
  current: Record<string, unknown> | undefined,
  cond: string | undefined,
  vals?: Record<string, unknown>,
  names?: Record<string, string>,
): boolean {
  if (!cond || !cond.trim()) return true;
  const tokens = tokenizeCondition(cond);
  let pos = 0;

  const peek = (): Token | undefined => tokens[pos];
  const consume = (): Token | undefined => tokens[pos++];

  function parseOperand(): unknown {
    const tok = consume();
    if (!tok) throw ddbErr('ValidationException', 'Unexpected end of ConditionExpression operand');
    if (tok.type === 'val') return resolveVal(tok.value, vals);
    if (tok.type === 'name') {
      const attr = resolveAttrName(tok.value, names);
      return current?.[attr];
    }
    throw ddbErr('ValidationException', `Invalid operand token: ${JSON.stringify(tok)}`);
  }

  function parsePrimary(): boolean {
    const tok = peek();
    if (!tok) throw ddbErr('ValidationException', 'Unexpected end of ConditionExpression');
    if (tok.type === 'lparen') {
      consume();
      const val = parseOr();
      const close = consume();
      if (!close || close.type !== 'rparen') {
        throw ddbErr('ValidationException', 'Unbalanced parentheses in ConditionExpression');
      }
      return val;
    }
    if (tok.type === 'kw' && (tok.value === 'ATTRIBUTE_EXISTS' || tok.value === 'ATTRIBUTE_NOT_EXISTS')) {
      consume();
      const open = consume();
      const attrTok = consume();
      const close = consume();
      if (open?.type !== 'lparen' || attrTok?.type !== 'name' || close?.type !== 'rparen') {
        throw ddbErr('ValidationException', `Malformed ${tok.value} clause`);
      }
      const attr = resolveAttrName(attrTok.value, names);
      const exists = current !== undefined && current[attr] !== undefined;
      return tok.value === 'ATTRIBUTE_EXISTS' ? exists : !exists;
    }

    const left = parseOperand();
    const opTok = consume();
    if (!opTok || opTok.type !== 'op') {
      throw ddbErr('ValidationException', `Expected comparison operator in ConditionExpression`);
    }
    const right = parseOperand();

    if (opTok.value === '=') return left === right;
    if (opTok.value === '<>') return left !== right;
    if (left === undefined || right === undefined) return false;
    if (typeof left === 'number' && typeof right === 'number') {
      if (opTok.value === '<') return left < right;
      if (opTok.value === '<=') return left <= right;
      if (opTok.value === '>') return left > right;
      return left >= right;
    }
    const lStr = String(left);
    const rStr = String(right);
    if (opTok.value === '<') return lStr < rStr;
    if (opTok.value === '<=') return lStr <= rStr;
    if (opTok.value === '>') return lStr > rStr;
    return lStr >= rStr;
  }

  function parseAnd(): boolean {
    let acc = parsePrimary();
    let nxt = peek();
    while (nxt?.type === 'kw' && nxt.value === 'AND') {
      consume();
      const rhs = parsePrimary();
      acc = acc && rhs;
      nxt = peek();
    }
    return acc;
  }

  function parseOr(): boolean {
    let acc = parseAnd();
    let nxt = peek();
    while (nxt?.type === 'kw' && nxt.value === 'OR') {
      consume();
      const rhs = parseAnd();
      acc = acc || rhs;
      nxt = peek();
    }
    return acc;
  }

  const result = parseOr();
  if (pos !== tokens.length) {
    throw ddbErr('ValidationException', `Unexpected trailing tokens in ConditionExpression`);
  }
  return result;
}

function applyUpdateExpression(
  current: Record<string, unknown>,
  expr: string,
  vals?: Record<string, unknown>,
  names?: Record<string, string>,
): Record<string, unknown> {
  const next = { ...current };
  const clauseRe = /\b(SET|ADD|REMOVE)\b/gi;
  const clauses: Array<{ kind: 'SET' | 'ADD' | 'REMOVE'; start: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = clauseRe.exec(expr)) !== null) {
    const kind = m[1].toUpperCase() as 'SET' | 'ADD' | 'REMOVE';
    clauses.push({ kind, start: m.index + m[0].length, end: expr.length });
  }
  for (let i = 0; i < clauses.length - 1; i++) {
    clauses[i].end = clauses[i + 1].start - clauses[i + 1].kind.length;
  }

  for (const c of clauses) {
    const body = expr.slice(c.start, c.end).trim();
    if (!body) continue;
    if (c.kind === 'SET') {
      for (const assign of body.split(',').map((s) => s.trim()).filter(Boolean)) {
        const [lhs, rhs] = assign.split('=').map((s) => s.trim());
        const attr = resolveAttrName(lhs, names);
        next[attr] = resolveVal(rhs, vals);
      }
    } else if (c.kind === 'ADD') {
      for (const part of body.split(',').map((s) => s.trim()).filter(Boolean)) {
        const [lhs, rhs] = part.split(/\s+/);
        const attr = resolveAttrName(lhs, names);
        const delta = resolveVal(rhs, vals);
        if (typeof delta !== 'number') {
          throw ddbErr('ValidationException', `ADD requires numeric delta for ${attr}`);
        }
        next[attr] = (typeof next[attr] === 'number' ? (next[attr] as number) : 0) + delta;
      }
    } else if (c.kind === 'REMOVE') {
      for (const lhs of body.split(',').map((s) => s.trim()).filter(Boolean)) {
        const attr = resolveAttrName(lhs, names);
        delete next[attr];
      }
    }
  }
  return next;
}

/**
 * Local in-memory DynamoDB DocumentClient mock for unit and mocked-integration tests.
 * Uses a recursive-descent parser for ConditionExpression (AND/OR/parentheses/attribute_*
 * functions and strict ExpressionAttributeNames/Values validation) plus multi-clause
 * UpdateExpression evaluation. NOT equivalent to live AWS DynamoDB; live integration
 * tests remain required against a deployed sandbox table.
 */
export function createInMemoryDdb(options?: {
  pkField?: string;
  skField?: string;
  initial?: Record<string, Record<string, unknown>>;
}) {
  const pkField = options?.pkField ?? 'PK';
  const skField = options?.skField ?? 'SK';
  const store = new Map<string, Record<string, unknown>>(
    Object.entries(options?.initial ?? {}).map(([k, v]) => [k, { ...v }]),
  );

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
        if (
          !evaluateConditionExpression(
            current,
            cmd.input.ConditionExpression,
            cmd.input.ExpressionAttributeValues as Record<string, unknown> | undefined,
            cmd.input.ExpressionAttributeNames,
          )
        ) {
          throw ddbErr('ConditionalCheckFailedException', 'The conditional request failed');
        }
        store.set(k, { ...item });
        return {};
      }

      if (cmd instanceof DeleteCommand) {
        const k = keyString(cmd.input.Key as Record<string, unknown>, pkField, skField);
        const current = store.get(k);
        if (
          !evaluateConditionExpression(
            current,
            cmd.input.ConditionExpression,
            cmd.input.ExpressionAttributeValues as Record<string, unknown> | undefined,
            cmd.input.ExpressionAttributeNames,
          )
        ) {
          throw ddbErr('ConditionalCheckFailedException', 'The conditional request failed');
        }
        store.delete(k);
        return {};
      }

      if (cmd instanceof UpdateCommand) {
        const k = keyString(cmd.input.Key as Record<string, unknown>, pkField, skField);
        const current = store.get(k);
        const vals = cmd.input.ExpressionAttributeValues as Record<string, unknown> | undefined;
        const names = cmd.input.ExpressionAttributeNames;
        if (!evaluateConditionExpression(current, cmd.input.ConditionExpression, vals, names)) {
          throw ddbErr('ConditionalCheckFailedException', 'The conditional request failed');
        }
        store.set(
          k,
          applyUpdateExpression(current ?? (cmd.input.Key as Record<string, unknown>), cmd.input.UpdateExpression!, vals, names),
        );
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
            if (
              !evaluateConditionExpression(
                current,
                tx.Put.ConditionExpression,
                tx.Put.ExpressionAttributeValues as Record<string, unknown> | undefined,
                tx.Put.ExpressionAttributeNames,
              )
            ) {
              throw ddbErr('TransactionCanceledException', 'Transaction canceled on Put');
            }
          } else if (tx.Update) {
            const current = store.get(keyString(tx.Update.Key as Record<string, unknown>, pkField, skField));
            if (
              !evaluateConditionExpression(
                current,
                tx.Update.ConditionExpression,
                tx.Update.ExpressionAttributeValues as Record<string, unknown> | undefined,
                tx.Update.ExpressionAttributeNames,
              )
            ) {
              throw ddbErr('TransactionCanceledException', 'Transaction canceled on Update');
            }
          } else if (tx.ConditionCheck) {
            const current = store.get(keyString(tx.ConditionCheck.Key as Record<string, unknown>, pkField, skField));
            if (
              !evaluateConditionExpression(
                current,
                tx.ConditionCheck.ConditionExpression,
                tx.ConditionCheck.ExpressionAttributeValues as Record<string, unknown> | undefined,
                tx.ConditionCheck.ExpressionAttributeNames,
              )
            ) {
              throw ddbErr('TransactionCanceledException', 'Transaction canceled on ConditionCheck');
            }
          } else if (tx.Delete) {
            const current = store.get(keyString(tx.Delete.Key as Record<string, unknown>, pkField, skField));
            if (
              !evaluateConditionExpression(
                current,
                tx.Delete.ConditionExpression,
                tx.Delete.ExpressionAttributeValues as Record<string, unknown> | undefined,
                tx.Delete.ExpressionAttributeNames,
              )
            ) {
              throw ddbErr('TransactionCanceledException', 'Transaction canceled on Delete');
            }
          }
        }
        for (const tx of txItems) {
          if (tx.Put?.Item) {
            const item = tx.Put.Item as Record<string, unknown>;
            store.set(keyString(item, pkField, skField), { ...item });
          } else if (tx.Update) {
            const k = keyString(tx.Update.Key as Record<string, unknown>, pkField, skField);
            const current = store.get(k) ?? (tx.Update.Key as Record<string, unknown>);
            store.set(
              k,
              applyUpdateExpression(
                current,
                tx.Update.UpdateExpression!,
                tx.Update.ExpressionAttributeValues as Record<string, unknown> | undefined,
                tx.Update.ExpressionAttributeNames,
              ),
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
