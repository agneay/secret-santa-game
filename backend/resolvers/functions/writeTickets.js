// Pipeline function (Groups table, transaction across PartyTickets too): stores one ticket
// per player and sets the group to REVEALED, all or nothing.
import { util } from '@aws-appsync/utils';

const TICKET_LIFETIME_SECONDS = 2 * 24 * 60 * 60;
const MAX_ENDPOINT_LENGTH = 512;

export function request(ctx) {
  const { groupId, tickets } = ctx.args;
  if (tickets.length === 0 || tickets.length > 99) {
    util.error('openParty needs between 1 and 99 tickets', 'ValidationError');
  }
  // Clients connect to whatever endpoint they're given, so accept only a secure WebSocket URL.
  tickets.forEach((t) => {
    if (t.endpoint.length > MAX_ENDPOINT_LENGTH || !util.matches('^wss://[^\\s/?#]+(/[^\\s?#]*)?$', t.endpoint)) {
      util.error('Each ticket endpoint must be a wss:// URL without a query string', 'ValidationError');
    }
  });
  const expiresAt = util.time.nowEpochSeconds() + TICKET_LIFETIME_SECONDS;
  const transactItems = tickets.map((t) => ({
    table: ctx.env.PARTY_TICKETS_TABLE,
    operation: 'PutItem',
    key: util.dynamodb.toMapValues({ groupId, userId: t.userId }),
    attributeValues: util.dynamodb.toMapValues({
      gameSessionId: t.gameSessionId,
      endpoint: t.endpoint,
      playerSessionId: t.playerSessionId,
      expiresAt,
    }),
  }));
  transactItems.push({
    table: ctx.env.GROUPS_TABLE,
    operation: 'UpdateItem',
    key: util.dynamodb.toMapValues({ id: groupId }),
    update: {
      expression: 'SET #status = :revealed, revealedAt = :now',
      expressionNames: { '#status': 'status' },
      expressionValues: util.dynamodb.toMapValues({
        ':revealed': 'REVEALED',
        ':now': util.time.nowISO8601(),
      }),
    },
  });
  return { operation: 'TransactWriteItems', transactItems };
}

export function response(ctx) {
  if (ctx.error) {
    util.error(ctx.error.message, ctx.error.type);
  }
  return { ...ctx.stash.group, status: 'REVEALED' };
}
