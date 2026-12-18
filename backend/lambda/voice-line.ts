/**
 * myVoiceLine(groupId): a fresh presigned link to Santa saying who the caller drew.
 * Only after the reveal, and only for the caller's own assignment. Calls Deeraj's
 * POST /voice in account D, which caches the clip, so repeat calls don't re-run Polly.
 * Until AI_BASE_URL is set, returns a mock link.
 */
import { GetCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { AssignmentItem, callerId, ddb, GameError, loadGroup, tableNames } from './shared/data';
import { signedPostJson } from './shared/signed-fetch';
import { voiceLineText } from './shared/voice-text';

interface VoiceLine {
  url: string;
  expiresAt: string;
}

export const handler = async (event: AppSyncResolverEvent<{ groupId: string }>): Promise<VoiceLine> => {
  const caller = callerId(event);
  const { groupId } = event.arguments;

  const group = await loadGroup(groupId);
  if (group.status !== 'REVEALED') {
    throw new GameError("Santa's voice line is ready on reveal night", 'InvalidStatus');
  }

  const { Item } = await ddb.send(
    new GetCommand({ TableName: tableNames.assignments, Key: { groupId, giverId: caller }, ConsistentRead: true }),
  );
  const assignment = Item as AssignmentItem | undefined;
  if (!assignment) throw new GameError("You don't have an assignment in this group", 'NotFound');

  const text = voiceLineText(assignment.receiverName);

  const baseUrl = process.env.AI_BASE_URL;
  if (!baseUrl) {
    return {
      url: 'https://example.com/mock/voice-line.mp3',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    };
  }
  return signedPostJson<VoiceLine>(`${baseUrl}/voice`, { groupId, playerId: caller, text });
};
