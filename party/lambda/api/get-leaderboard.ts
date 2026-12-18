import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { APIGatewayProxyResultV2, LambdaFunctionURLEvent } from 'aws-lambda';
import { sortLeaderboardEntries } from '../game/scoring';
import { getDdbClient, queryGroupLeaderboard, requireTableName } from '../shared/dynamodb';
import { httpJson } from '../shared/responses';
import type { LeaderboardEntry } from '../shared/types';
import { encodeLeaderboardCursor, parseLeaderboardQuery, ValidationError } from '../shared/validation';

export interface GetLeaderboardDeps {
  ddb: DynamoDBDocumentClient;
  tableName: string;
  mock?: boolean;
}

export interface GetLeaderboardResponse {
  groupId: string;
  entries: LeaderboardEntry[];
  nextToken?: string;
}

export async function handleGetLeaderboard(
  event: LambdaFunctionURLEvent,
  deps: GetLeaderboardDeps,
): Promise<APIGatewayProxyResultV2> {
  const method = event.requestContext.http.method.toUpperCase();
  const normPath = event.rawPath.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
  if (method !== 'GET' || (normPath !== '/' && normPath !== '/leaderboard')) {
    return httpJson(404, { error: 'Not found. Use GET /leaderboard?groupId=...' });
  }

  let query: ReturnType<typeof parseLeaderboardQuery>;
  try {
    query = parseLeaderboardQuery(event.queryStringParameters);
  } catch (err) {
    if (err instanceof ValidationError) {
      return httpJson(400, { error: err.message, code: err.code });
    }
    throw err;
  }

  if (deps.mock) {
    const mockEntries: LeaderboardEntry[] = [{ userId: 'u-1', score: 120, badges: ['fast-unwrapper'] }];
    return httpJson(200, { groupId: query.groupId, entries: mockEntries } satisfies GetLeaderboardResponse);
  }

  const rawItems = await queryGroupLeaderboard(deps.ddb, deps.tableName, query.groupId);
  const sanitized: LeaderboardEntry[] = rawItems.map((item) => ({
    userId: item.userId,
    score: typeof item.score === 'number' && Number.isFinite(item.score) ? Math.floor(item.score) : 0,
    badges: Array.isArray(item.badges) ? item.badges.filter((b): b is string => typeof b === 'string') : [],
  }));

  const sorted = sortLeaderboardEntries(sanitized);
  const page = sorted.slice(query.offset, query.offset + query.limit);
  const hasMore = query.offset + page.length < sorted.length;

  console.log(
    JSON.stringify({
      event: 'leaderboard_queried',
      groupId: query.groupId,
      returned: page.length,
      total: sorted.length,
    }),
  );

  return httpJson(200, {
    groupId: query.groupId,
    entries: page,
    ...(hasMore ? { nextToken: encodeLeaderboardCursor(query.groupId, query.offset + page.length) } : {}),
  } satisfies GetLeaderboardResponse);
}

export const handler = async (event: LambdaFunctionURLEvent): Promise<APIGatewayProxyResultV2> => {
  try {
    return await handleGetLeaderboard(event, {
      ddb: getDdbClient(),
      tableName: requireTableName('LEADERBOARD_TABLE'),
      mock: process.env.MOCK === 'true',
    });
  } catch (err) {
    console.error(JSON.stringify({ event: 'leaderboard_api_error', error: (err as Error).name }));
    return httpJson(502, { error: 'Failed to retrieve leaderboard' });
  }
};
