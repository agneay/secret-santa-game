// Pipeline function for myWishlist, myAssignment and myPartyTicket. The sort key is always the
// caller's own ID from their sign-in token, so nobody can read another player's item.
// The pipeline puts the table's sort-key name (userId or giverId) in ctx.stash.ownerKey.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const key = { groupId: ctx.args.groupId };
  key[ctx.stash.ownerKey] = ctx.identity.sub;
  return { operation: 'GetItem', key: util.dynamodb.toMapValues(key), consistentRead: true };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.result;
}
