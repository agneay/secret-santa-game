// Pipeline function (Members table): stops the request unless the caller belongs to the group.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  return {
    operation: 'GetItem',
    key: util.dynamodb.toMapValues({ groupId: ctx.args.groupId, userId: ctx.identity.sub }),
    consistentRead: true,
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  if (!ctx.result) {
    util.unauthorized();
  }
  ctx.stash.member = ctx.result;
  return ctx.result;
}
