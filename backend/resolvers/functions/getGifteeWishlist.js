// Pipeline function for myGifteeWishlist (leaderboard Lambda). The previous steps checked the
// kickoff (REVEALED) and loaded the caller's own assignment (giverId = caller), so the only
// wishlist anyone can read here is the one of the person they're buying for, and only the
// wishes they unlocked in the party. No assignment means nothing to show.
import { util, runtime } from '@aws-appsync/utils';

export function request(ctx) {
  const assignment = ctx.prev.result;
  if (!assignment || !assignment.receiverId) {
    runtime.earlyReturn(null);
  }
  return {
    operation: 'Invoke',
    payload: {
      action: 'unlockedWishes',
      groupId: ctx.args.groupId,
      santaId: ctx.identity.sub,
      gifteeId: assignment.receiverId,
    },
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
