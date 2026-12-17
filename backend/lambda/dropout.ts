/**
 * dropOut(groupId): the caller leaves the group.
 *   OPEN      remove them and their wishlist; nothing else changes.
 *   DRAWN     remove them and repair the draw with the fewest changes (see shared/repair.ts).
 *   REVEALED  rejected.
 * Changed givers find out by re-reading myAssignment after onGroupUpdated fires; nobody
 * else's assignment changes, and no assignment is ever sent to anyone but its giver.
 */
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { repairAfterDropout } from './shared/repair';
import {
  callerId,
  ddb,
  GameError,
  GroupItem,
  loadAssignments,
  loadGroup,
  loadMembers,
  requireMember,
  secureRng,
  tableNames,
} from './shared/data';

export const handler = async (event: AppSyncResolverEvent<{ groupId: string }>): Promise<GroupItem> => {
  const caller = callerId(event);
  const { groupId } = event.arguments;

  const group = await loadGroup(groupId);
  await requireMember(groupId, caller);

  if (group.status === 'REVEALED') {
    throw new GameError("You can't drop out after the reveal", 'InvalidStatus');
  }
  if (group.organiserId === caller) {
    throw new GameError("The organiser can't drop out. Ask another member to start a new group instead.", 'InvalidStatus');
  }

  const leaveItems = [
    { Delete: { TableName: tableNames.members, Key: { groupId, userId: caller } } },
    { Delete: { TableName: tableNames.wishlists, Key: { groupId, userId: caller } } },
  ];
  const statusMustBe = (status: GroupItem['status']) => ({
    ConditionCheck: {
      TableName: tableNames.groups,
      Key: { id: groupId },
      ConditionExpression: '#status = :status',
      ExpressionAttributeNames: { '#status': 'status' },
      ExpressionAttributeValues: { ':status': status },
    },
  });

  if (group.status === 'OPEN') {
    await ddb.send(new TransactWriteCommand({ TransactItems: [...leaveItems, statusMustBe('OPEN')] }));
    console.log(JSON.stringify({ event: 'dropout', groupId, status: 'OPEN' }));
    return group;
  }

  // DRAWN: repair the gift chain.
  const [members, rows] = await Promise.all([loadMembers(groupId), loadAssignments(groupId)]);
  const names = new Map(members.map((m) => [m.userId, m.displayName]));
  const current = new Map(rows.map((r) => [r.giverId, r.receiverId]));

  const { assignment, changedGivers } = repairAfterDropout(
    current,
    caller,
    group.offLimits ?? [],
    secureRng,
    (id) => names.get(id) ?? id,
  );

  const now = new Date().toISOString();
  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        ...leaveItems,
        { Delete: { TableName: tableNames.assignments, Key: { groupId, giverId: caller } } },
        ...changedGivers.map((giverId) => {
          const receiverId = assignment.get(giverId) as string;
          return {
            Put: {
              TableName: tableNames.assignments,
              Item: { groupId, giverId, receiverId, receiverName: names.get(receiverId), assignedAt: now },
            },
          };
        }),
        statusMustBe('DRAWN'),
      ],
    }),
  );

  console.log(JSON.stringify({ event: 'dropout', groupId, status: 'DRAWN', changedGivers: changedGivers.length }));
  return group;
};
