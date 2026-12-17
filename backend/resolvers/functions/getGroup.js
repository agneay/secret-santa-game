// Pipeline function (Groups table): loads the group and enforces the rules the
// pipeline put in the stash: organiser-only, and which statuses are allowed.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  return {
    operation: 'GetItem',
    key: util.dynamodb.toMapValues({ id: ctx.args.groupId }),
    consistentRead: true,
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  const group = ctx.result;
  if (!group) {
    util.error('Group not found', 'NotFound');
  }
  if (ctx.stash.requireOrganiser && group.organiserId !== ctx.identity.sub) {
    util.unauthorized();
  }
  const allowed = ctx.stash.allowedStatus;
  if (allowed && allowed.length > 0 && !allowed.includes(group.status)) {
    util.error(`Not allowed while the group is ${group.status}`, 'InvalidStatus');
  }
  ctx.stash.group = group;
  return group;
}
