// Pipeline function for myGifteeWishlist (Wishlists table). The previous step loaded the
// caller's own assignment (giverId = caller), so the only wishlist anyone can read here is
// the one of the person they're buying for. No assignment means nothing to show.
import { util, runtime } from '@aws-appsync/utils';

export function request(ctx) {
  const assignment = ctx.prev.result;
  if (!assignment || !assignment.receiverId) {
    runtime.earlyReturn(null);
  }
  return {
    operation: 'GetItem',
    key: util.dynamodb.toMapValues({ groupId: ctx.args.groupId, userId: assignment.receiverId }),
    consistentRead: true,
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
