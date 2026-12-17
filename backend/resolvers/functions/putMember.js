// Pipeline function (Members table): adds the caller to the group. Joining twice is harmless.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const claims = ctx.identity.claims || {};
  return {
    operation: 'PutItem',
    key: util.dynamodb.toMapValues({ groupId: ctx.args.groupId, userId: ctx.identity.sub }),
    attributeValues: util.dynamodb.toMapValues({
      displayName: claims.name || ctx.identity.username,
      joinedAt: util.time.nowISO8601(),
    }),
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.group;
}
