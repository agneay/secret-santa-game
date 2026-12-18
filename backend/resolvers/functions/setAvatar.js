// Pipeline function (Members table): sets the caller's own avatar in a group.
// Only preset keys (contract section 1, "Avatars"). The condition makes it members-only:
// a caller with no Members row gets Unauthorized, and no row is created.
import { util } from '@aws-appsync/utils';

const AVATARS = ['avatar/elf', 'avatar/reindeer', 'avatar/snowman', 'avatar/santa', 'avatar/gingerbread', 'avatar/penguin'];

export function request(ctx) {
  if (!AVATARS.includes(ctx.args.avatarKey)) {
    util.error('Unknown avatar', 'InvalidAvatar');
  }
  return {
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ groupId: ctx.args.groupId, userId: ctx.identity.sub }),
    update: {
      expression: 'SET avatarKey = :avatarKey',
      expressionValues: util.dynamodb.toMapValues({ ':avatarKey': ctx.args.avatarKey }),
    },
    condition: { expression: 'attribute_exists(userId)' },
  };
}

export function response(ctx) {
  if (ctx.error) {
    if (ctx.error.type === 'DynamoDB:ConditionalCheckFailedException') {
      util.unauthorized();
    }
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.group;
}
