/**
 * runDraw(groupId): organiser only, group must be OPEN.
 * Writes every assignment and flips the group to DRAWN in one transaction, so a failure
 * can't leave half a draw behind, and two clicks on "Run draw" can't both succeed.
 */
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { drawAssignments, MAX_PLAYERS } from './shared/draw';
import { callerId, ddb, GameError, GroupItem, loadGroup, loadMembers, secureRng, tableNames } from './shared/data';

export const handler = async (event: AppSyncResolverEvent<{ groupId: string }>): Promise<GroupItem> => {
  const caller = callerId(event);
  const { groupId } = event.arguments;

  const group = await loadGroup(groupId);
  if (group.organiserId !== caller) {
    throw new GameError('Only the organiser can run the draw', 'Unauthorized');
  }
  if (group.status !== 'OPEN') {
    throw new GameError(`The draw has already run (the group is ${group.status})`, 'InvalidStatus');
  }

  const members = await loadMembers(groupId);
  if (members.length > MAX_PLAYERS) {
    throw new GameError(`A group can have at most ${MAX_PLAYERS} players`, 'ValidationError');
  }
  const names = new Map(members.map((m) => [m.userId, m.displayName]));

  const { assignment, singleChain } = drawAssignments(
    members.map((m) => m.userId),
    group.offLimits ?? [],
    secureRng,
    (id) => names.get(id) ?? id,
  );

  const now = new Date().toISOString();
  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        ...[...assignment].map(([giverId, receiverId]) => ({
          Put: {
            TableName: tableNames.assignments,
            Item: { groupId, giverId, receiverId, receiverName: names.get(receiverId), assignedAt: now },
          },
        })),
        {
          Update: {
            TableName: tableNames.groups,
            Key: { id: groupId },
            UpdateExpression: 'SET #status = :drawn, drawnAt = :now, singleChain = :singleChain',
            ConditionExpression: '#status = :open',
            ExpressionAttributeNames: { '#status': 'status' },
            ExpressionAttributeValues: { ':drawn': 'DRAWN', ':open': 'OPEN', ':now': now, ':singleChain': singleChain },
          },
        },
      ],
    }),
  );

  // Log counts only. Never log who drew whom.
  console.log(JSON.stringify({ event: 'draw_run', groupId, players: members.length, singleChain }));
  return { ...group, status: 'DRAWN' };
};
