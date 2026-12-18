// Pipeline function (Wishlists table): saves the caller's own wishlist.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const items = ctx.args.items.map((item) => item.trim()).filter((item) => item.length > 0);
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
