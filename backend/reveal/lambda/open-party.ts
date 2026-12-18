/**
 * Step 3: create the party (POST /party in project C, or a mock) and hand every player
 * their ticket through the IAM-only openParty mutation, which sets the group to REVEALED.
 * Both happen in one Lambda so join tokens never enter the execution history, and a retry
 * always uses the newest tokens (POST /party issues fresh ones on every call).
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, GroupItem, tableNames } from '../../lambda/shared/data';
import { mockParty, OPEN_PARTY_MUTATION, requireId, RevealError, ticketsFromParty } from './shared/party';
import { appsyncGraphql, postFunctionUrl } from './shared/signed';

export const handler = async (event: { groupId?: unknown; playerIds?: unknown }) => {
  const groupId = requireId(event?.groupId, 'groupId');
  if (!Array.isArray(event.playerIds) || event.playerIds.length === 0) throw new RevealError('BadInput', 'playerIds is empty');
  const playerIds = event.playerIds.map((id, i) => requireId(id, `playerIds[${i}]`));

  // A retry after openParty already succeeded must not open a second party.
  const { Item } = await ddb.send(new GetCommand({ TableName: tableNames.groups, Key: { id: groupId }, ConsistentRead: true }));
  const status = (Item as GroupItem | undefined)?.status;
  if (status === 'REVEALED') return { groupId, status, opened: false };
  if (status !== 'DRAWN') throw new RevealError('NotDrawn', `Group is ${status ?? 'missing'}`);

  const partyUrl = process.env.PARTY_BASE_URL;
  const party = partyUrl
    ? await postFunctionUrl<unknown>(`${partyUrl}/party`, { groupId, playerIds }, 'party-api', 15_000)
    : mockParty(groupId, playerIds);
  const tickets = ticketsFromParty(party, playerIds);

  const data = await appsyncGraphql<{ openParty: { status: string } }>(OPEN_PARTY_MUTATION, { groupId, tickets });
  console.log(JSON.stringify({ event: 'party_opened', players: tickets.length, mode: partyUrl ? 'live' : 'mock' }));
  return { groupId, status: data.openParty.status, opened: true, gameSessionId: tickets[0].gameSessionId };
};
