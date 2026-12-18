// Pipeline function (Groups table): replaces the group's off-limits pairs.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const pairs = ctx.args.pairs;
  if (pairs.length > 200) {
    util.error('Too many off-limits pairs (at most 200)', 'ValidationError');
  }
  pairs.forEach((p) => {
    if (p.a === p.b) {
      util.error('An off-limits pair needs two different players', 'ValidationError');
    }
  });
  return {
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ id: ctx.args.groupId }),
    update: {
      expression: 'SET offLimits = :pairs',
      expressionValues: util.dynamodb.toMapValues({ ':pairs': pairs }),
    },
    condition: {
      expression: '#status = :open',
      expressionNames: { '#status': 'status' },
      expressionValues: util.dynamodb.toMapValues({ ':open': 'OPEN' }),
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
