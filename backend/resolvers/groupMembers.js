// Field resolver for Group.members (Members table).
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  return {
    operation: 'Query',
    query: {
      expression: 'groupId = :groupId',
      expressionValues: util.dynamodb.toMapValues({ ':groupId': ctx.source.id }),
    },
    consistentRead: true,
    limit: 100,
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result.items;
}
