import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayRequestAuthorizerEvent } from 'aws-lambda';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authorizeConnect, handler as authorizerHandler } from '../lambda/authorizer/connect';
import { generateJoinToken, hashJoinToken } from '../lambda/utils/token-hash';

const NOW_SEC = 1_700_000_000;
const FUTURE_SEC = NOW_SEC + 3600;
const PAST_SEC = NOW_SEC - 60;

function makeEvent(query?: Record<string, string>): APIGatewayRequestAuthorizerEvent {
  return {
    type: 'REQUEST',
    methodArn: 'arn:aws:execute-api:ap-south-1:670163018229:api123/prod/$connect',
    resource: '$connect',
    path: '$connect',
    httpMethod: 'GET',
    headers: {},
    multiValueHeaders: {},
    pathParameters: null,
    queryStringParameters: query ?? null,
    multiValueQueryStringParameters: null,
    stageVariables: null,
    requestContext: {} as APIGatewayRequestAuthorizerEvent['requestContext'],
  };
}

function mockDdb(metaItem: unknown, playerItems: unknown[]): DynamoDBDocumentClient {
  return {
    send: vi.fn(async (cmd: { input?: Record<string, unknown> }) => {
      if (cmd.input && 'Key' in cmd.input) {
        return { Item: metaItem };
      }
      return { Items: playerItems };
    }),
  } as unknown as DynamoDBDocumentClient;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WebSocket $connect authorizer', () => {
  const validToken = generateJoinToken();
  const validHash = hashJoinToken(validToken);

  const validMeta = {
    PK: 'PARTY#pty-1',
    SK: 'META',
    partyId: 'pty-1',
    groupId: 'g-1',
    status: 'LOBBY',
    expiresAt: FUTURE_SEC,
  };

  const validPlayer = {
    PK: 'PARTY#pty-1',
    SK: 'PLAYER#u-1',
    partyId: 'pty-1',
    groupId: 'g-1',
    userId: 'u-1',
    tokenHash: validHash,
    connectionStatus: 'PENDING',
    expiresAt: FUTURE_SEC,
  };

  it('allows connection for a valid party and token without logging sensitive values', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ddb = mockDdb(validMeta, [validPlayer]);

    const res = await authorizeConnect(makeEvent({ party: 'pty-1', token: validToken }), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });

    expect(res.principalId).toBe('u-1');
    expect(res.policyDocument.Statement[0]).toMatchObject({ Effect: 'Allow', Action: 'execute-api:Invoke' });
    expect(res.context).toEqual({
      partyId: 'pty-1',
      groupId: 'g-1',
      userId: 'u-1',
      expiresAt: String(FUTURE_SEC),
    });

    const logged = [...logSpy.mock.calls, ...warnSpy.mock.calls].flat().join(' ');
    expect(logged).not.toContain(validToken);
    expect(logged).not.toContain(validHash);
  });

  it('denies invalid token without logging the raw token', async () => {
    const wrongToken = generateJoinToken();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ddb = mockDdb(validMeta, [validPlayer]);

    const res = await authorizeConnect(makeEvent({ party: 'pty-1', token: wrongToken }), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });

    expect(res.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
    const logged = warnSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain(wrongToken);
    expect(logged).not.toContain(validToken);
  });

  it('denies missing token or malformed token without logging it', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ddb = mockDdb(validMeta, [validPlayer]);

    const missing = await authorizeConnect(makeEvent({ party: 'pty-1' }), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });
    expect(missing.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });

    const badToken = 'bad$secret!token';
    const malformed = await authorizeConnect(makeEvent({ party: 'pty-1', token: badToken }), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });
    expect(malformed.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
    expect(warnSpy.mock.calls.flat().join(' ')).not.toContain(badToken);
  });

  it('denies missing party parameter or missing party record', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const noParam = await authorizeConnect(makeEvent({ token: validToken }), {
      ddb: mockDdb(validMeta, [validPlayer]),
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });
    expect(noParam.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });

    const noRecord = await authorizeConnect(makeEvent({ party: 'pty-missing', token: validToken }), {
      ddb: mockDdb(undefined, []),
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });
    expect(noRecord.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
  });

  it('denies expired party', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ddb = mockDdb({ ...validMeta, expiresAt: PAST_SEC }, [validPlayer]);

    const res = await authorizeConnect(makeEvent({ party: 'pty-1', token: validToken }), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });
    expect(res.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
  });

  it('denies when player record is missing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ddb = mockDdb(validMeta, []);

    const res = await authorizeConnect(makeEvent({ party: 'pty-1', token: validToken }), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });
    expect(res.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
  });

  it('paginates QueryCommand across LastEvaluatedKey pages', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const otherToken = generateJoinToken();
    const ddb = {
      send: vi.fn(async (cmd: { input?: Record<string, unknown> }) => {
        if (cmd.input && 'Key' in cmd.input) {
          return { Item: validMeta };
        }
        if (!cmd.input?.ExclusiveStartKey) {
          return {
            Items: [{ ...validPlayer, SK: 'PLAYER#u-other', userId: 'u-other', tokenHash: hashJoinToken(otherToken) }],
            LastEvaluatedKey: { PK: 'PARTY#pty-1', SK: 'PLAYER#u-other' },
          };
        }
        return { Items: [validPlayer] };
      }),
    } as unknown as DynamoDBDocumentClient;

    const res = await authorizeConnect(makeEvent({ party: 'pty-1', token: validToken }), {
      ddb,
      tableName: 'PartyState',
      nowSeconds: () => NOW_SEC,
    });
    expect(res.principalId).toBe('u-1');
    expect(res.policyDocument.Statement[0]).toMatchObject({ Effect: 'Allow' });
  });

  it('exported handler returns Deny safely when PARTY_STATE_TABLE is missing', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const prev = process.env.PARTY_STATE_TABLE;
    delete process.env.PARTY_STATE_TABLE;
    try {
      const res = await authorizerHandler(makeEvent({ party: 'pty-1', token: validToken }));
      expect(res.policyDocument.Statement[0]).toMatchObject({ Effect: 'Deny' });
      expect(errSpy).toHaveBeenCalled();
    } finally {
      if (prev !== undefined) process.env.PARTY_STATE_TABLE = prev;
    }
  });
});
