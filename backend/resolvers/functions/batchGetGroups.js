// Pipeline function (Groups table): loads the groups found by myGroupIds.
import { util, runtime } from '@aws-appsync/utils';

export function request(ctx) {
  const ids = ctx.prev.result;
  if (ids.length === 0) {
    runtime.earlyReturn([]);
  }
  const tables = {};
  tables[ctx.env.GROUPS_TABLE] = {
    keys: ids.map((id) => util.dynamodb.toMapValues({ id })),
    consistentRead: true,
  };
  return { operation: 'BatchGetItem', tables };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result.data[ctx.env.GROUPS_TABLE].filter((group) => group !== null);
}
