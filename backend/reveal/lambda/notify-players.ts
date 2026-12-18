/**
 * Step 4: push "Your Secret Santa reveal is live!" to every player's registered Android devices.
 * Best effort: players without push see the in-game alert, because openParty already fired
 * onGroupUpdated with status REVEALED. Logs counts only.
 */
import { PublishCommand } from '@aws-sdk/client-sns';
import { DeleteCommand, GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, GroupItem, tableNames } from '../../lambda/shared/data';
import { requireId } from './shared/party';
import { platformAppArn, sns } from './shared/platform-app';
import { revealPushMessage } from './shared/push';

export const handler = async (event: { groupId?: unknown; playerIds?: unknown }) => {
  const groupId = requireId(event?.groupId, 'groupId');
  const playerIds = Array.isArray(event.playerIds) ? event.playerIds.map((id, i) => requireId(id, `playerIds[${i}]`)) : [];

  if (!(await platformAppArn())) return { groupId, sent: 0, skipped: 'push not configured' };

  const { Item } = await ddb.send(new GetCommand({ TableName: tableNames.groups, Key: { id: groupId } }));
  const message = revealPushMessage(groupId, String((Item as GroupItem | undefined)?.name ?? ''));
  const table = process.env.PUSH_ENDPOINTS_TABLE!;

  let sent = 0;
  let failed = 0;
  let removed = 0;
  for (const userId of playerIds) {
    const { Items = [] } = await ddb.send(
      new QueryCommand({ TableName: table, KeyConditionExpression: 'userId = :u', ExpressionAttributeValues: { ':u': userId } }),
    );
    for (const device of Items) {
      try {
        await sns.send(new PublishCommand({ TargetArn: String(device.endpointArn), MessageStructure: 'json', Message: message }));
        sent++;
      } catch (err) {
        const name = (err as Error).name;
        if (name === 'EndpointDisabledException' || name === 'EndpointDisabled' || name === 'NotFoundException') {
          // The app was uninstalled or the token expired: forget the device.
          await ddb.send(new DeleteCommand({ TableName: table, Key: { userId, deviceKey: device.deviceKey } }));
          removed++;
        } else {
          failed++;
          console.error(JSON.stringify({ event: 'push_error', error: name }));
        }
      }
    }
  }
  console.log(JSON.stringify({ event: 'push_sent', players: playerIds.length, sent, failed, removed }));
  return { groupId, sent, failed, removed };
};
