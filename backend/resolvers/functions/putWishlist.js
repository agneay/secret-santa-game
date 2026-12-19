// Pipeline function (Wishlists table): saves the caller's own wishlist.
// At least MIN_WISHES different wishes: the Santa unlocks 1 at the kickoff, 2 for playing the
// party race and all of them for winning, so shorter lists would leave nothing to race for.
import { util } from '@aws-appsync/utils';

const MIN_WISHES = 3;

export function request(ctx) {
  const items = [];
  const seen = [];
  ctx.args.items.forEach((raw) => {
    const item = raw.trim();
    const key = item.toLowerCase();
    if (item.length > 0 && seen.indexOf(key) < 0) {
      seen.push(key);
      items.push(item);
    }
  });
  if (items.length < MIN_WISHES) {
    util.error(
      'Add at least 3 different wishes. Your Santa unlocks them by playing the unwrapping race!',
      'WishlistTooShort',
    );
  }
  if (items.length > 20) {
    util.error('A wishlist can have at most 20 items', 'ValidationError');
  }
  items.forEach((item) => {
    if (item.length > 200) {
      util.error('Each wishlist item can be at most 200 characters', 'ValidationError');
    }
  });
  return {
    operation: 'PutItem',
    key: util.dynamodb.toMapValues({ groupId: ctx.args.groupId, userId: ctx.identity.sub }),
    attributeValues: util.dynamodb.toMapValues({ items, updatedAt: util.time.nowISO8601() }),
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
