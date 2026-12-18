/**
 * Step 2 (once per player, at most 5 at a time): ask account D to make this player's
 * "You drew …" clip now, so it's cached before they open the reveal. Best effort: if it
 * fails, myVoiceLine makes the clip on first open instead.
 * The text must match myVoiceLine's exactly, or the cache key won't match; both use voiceLineText.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import { AssignmentItem, ddb, tableNames } from '../../lambda/shared/data';
import { voiceLineText } from '../../lambda/shared/voice-text';
import { RevealError, requireId } from './shared/party';
import { postFunctionUrl } from './shared/signed';

export const handler = async (event: { groupId?: unknown; userId?: unknown }): Promise<{ userId: string; warmed: boolean }> => {
  const groupId = requireId(event?.groupId, 'groupId');
  const userId = requireId(event?.userId, 'userId');

  const baseUrl = process.env.AI_BASE_URL;
  if (!baseUrl) return { userId, warmed: false }; // AI API not wired up: mock mode

  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.assignments, Key: { groupId, giverId: userId }, ConsistentRead: true }),
  );
  const assignment = Item as AssignmentItem | undefined;
  if (!assignment) throw new RevealError('AssignmentsIncomplete', 'Player has no assignment');

  await postFunctionUrl(`${baseUrl}/voice`, { groupId, playerId: userId, text: voiceLineText(assignment.receiverName) }, 'ai-voice');
  return { userId, warmed: true };
};
