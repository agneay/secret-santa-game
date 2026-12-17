// Pipeline function (Groups table): sets when reveal night starts.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  return {
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ id: ctx.args.groupId }),
    update: {
      expression: 'SET revealAt = :revealAt',
      expressionValues: util.dynamodb.toMapValues({ ':revealAt': ctx.args.revealAt }),
    },
    condition: {
      expression: '#status <> :revealed',
      expressionNames: { '#status': 'status' },
      expressionValues: util.dynamodb.toMapValues({ ':revealed': 'REVEALED' }),
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
