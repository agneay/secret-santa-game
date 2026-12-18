// Pipeline function (Members table): adds the caller to the group. Joining twice is harmless:
// it refreshes the display name and keeps joinedAt and the chosen avatar.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const claims = ctx.identity.claims || {};
  return {
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ groupId: ctx.args.groupId, userId: ctx.identity.sub }),
    update: {
      expression: 'SET displayName = :displayName, joinedAt = if_not_exists(joinedAt, :now)',
      expressionValues: util.dynamodb.toMapValues({
        ':displayName': claims.name || ctx.identity.username,
        ':now': util.time.nowISO8601(),
      }),
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.group;
}
