// Unit resolver (Groups table, transaction across Members too): creates the group and makes
// the caller its organiser and first member, all or nothing.
import { util } from '@aws-appsync/utils';

export function request(ctx) {
  const name = ctx.args.name.trim();
  const currency = ctx.args.currency.trim().toUpperCase();
  const budget = ctx.args.budget;
  if (name.length === 0 || name.length > 80) {
    util.error('Group name must be 1 to 80 characters', 'ValidationError');
  }
  if (budget <= 0 || budget > 1000000) {
    util.error('Budget must be between 1 and 1,000,000', 'ValidationError');
  }
  if (currency.length !== 3) {
    util.error('Currency must be a 3-letter code, such as INR', 'ValidationError');
  }

  const id = util.autoId();
  const userId = ctx.identity.sub;
  const now = util.time.nowISO8601();
  const claims = ctx.identity.claims || {};
  const fields = { name, budget, currency, organiserId: userId, offLimits: [], status: 'OPEN', createdAt: now };
  ctx.stash.group = { id, ...fields };

  return {
    operation: 'TransactWriteItems',
    transactItems: [
      {
        table: ctx.env.GROUPS_TABLE,
        operation: 'PutItem',
        key: util.dynamodb.toMapValues({ id }),
        attributeValues: util.dynamodb.toMapValues(fields),
        condition: { expression: 'attribute_not_exists(id)' },
      },
      {
        table: ctx.env.MEMBERS_TABLE,
        operation: 'PutItem',
        key: util.dynamodb.toMapValues({ groupId: id, userId }),
        attributeValues: util.dynamodb.toMapValues({
          displayName: claims.name || ctx.identity.username,
          joinedAt: now,
        }),
      },
    ],
  };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return ctx.stash.group;
}
