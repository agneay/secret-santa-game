/**
 * Step 1: check the group is ready for its reveal and list its players.
 * Returns player IDs only. Who drew whom never enters the execution history.
 */
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, GroupItem, tableNames } from '../../lambda/shared/data';
import { RevealError, requireId } from './shared/party';

export interface LoadGroupOutput {
  groupId: string;
  alreadyRevealed: boolean;
  playerIds: string[];
}

async function queryAll(table: string, groupId: string, attr: string): Promise<string[]> {
  const ids: string[] = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const out = await ddb.send(
      new QueryCommand({
        TableName: table,
        KeyConditionExpression: 'groupId = :g',
        ExpressionAttributeValues: { ':g': groupId },
        ProjectionExpression: attr,
        ConsistentRead: true,
        ExclusiveStartKey,
      }),
    );
    (out.Items ?? []).forEach((i) => ids.push(String(i[attr])));
    ExclusiveStartKey = out.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return ids;
}

export const handler = async (event: { groupId?: unknown }): Promise<LoadGroupOutput> => {
  const groupId = requireId(event?.groupId, 'groupId');
  const { Item } = await ddb.send(new GetCommand({ TableName: tableNames.groups, Key: { id: groupId }, ConsistentRead: true }));
  const group = Item as GroupItem | undefined;
  if (!group) throw new RevealError('GroupNotFound', 'Group not found');
  if (group.status === 'REVEALED') return { groupId, alreadyRevealed: true, playerIds: [] };
  if (group.status !== 'DRAWN') throw new RevealError('NotDrawn', `Group is ${group.status}; run the draw first`);

  const [playerIds, givers] = await Promise.all([
    queryAll(tableNames.members, groupId, 'userId'),
    queryAll(tableNames.assignments, groupId, 'giverId'),
  ]);
  const giverSet = new Set(givers);
  if (playerIds.length < 2 || playerIds.some((id) => !giverSet.has(id))) {
    throw new RevealError('AssignmentsIncomplete', 'Not every member has an assignment');
  }
  console.log(JSON.stringify({ event: 'reveal_loaded', players: playerIds.length }));
  return { groupId, alreadyRevealed: false, playerIds };
};
