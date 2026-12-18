/**
 * Runs every minute (EventBridge Scheduler). Starts the reveal workflow for every DRAWN group
 * whose revealAt has arrived. The execution name is deterministic, so overlapping ticks or a
 * repeat tick can't start the same reveal twice; ExecutionAlreadyExists just means "already started".
 * Reads only id, status and revealAt; logs counts only.
 */
import { ExecutionAlreadyExists, SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { ddb, tableNames } from '../../lambda/shared/data';
import { dueGroups, executionName, GroupRow } from './shared/tick';

const sfn = new SFNClient({});

async function scanDrawnGroups(): Promise<GroupRow[]> {
  const rows: GroupRow[] = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const out = await ddb.send(
      new ScanCommand({
        TableName: tableNames.groups,
        ProjectionExpression: 'id, #s, revealAt',
        FilterExpression: '#s = :drawn AND attribute_exists(revealAt)',
        ExpressionAttributeNames: { '#s': 'status' },
        ExpressionAttributeValues: { ':drawn': 'DRAWN' },
        ExclusiveStartKey,
      }),
    );
    rows.push(...((out.Items ?? []) as GroupRow[]));
    ExclusiveStartKey = out.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return rows;
}

export const handler = async (): Promise<{ due: number; started: number; alreadyStarted: number; failed: number }> => {
  const stateMachineArn = process.env.STATE_MACHINE_ARN;
  if (!stateMachineArn) throw new Error('Missing environment variable STATE_MACHINE_ARN');

  const due = dueGroups(await scanDrawnGroups(), Date.now());
  let started = 0;
  let alreadyStarted = 0;
  let failed = 0;
  for (const g of due) {
    try {
      await sfn.send(
        new StartExecutionCommand({
          stateMachineArn,
          name: executionName(g.groupId, g.revealAtMs),
          input: JSON.stringify({ groupId: g.groupId }),
        }),
      );
      started++;
    } catch (err) {
      if (err instanceof ExecutionAlreadyExists) alreadyStarted++;
      else {
        failed++;
        console.error(JSON.stringify({ event: 'reveal_start_error', error: (err as Error).name }));
      }
    }
  }
  if (due.length) console.log(JSON.stringify({ event: 'reveal_tick', due: due.length, started, alreadyStarted, failed }));
  if (failed) throw new Error(`${failed} reveal(s) failed to start`); // surfaces in the Lambda error alarm; next tick retries
  return { due: due.length, started, alreadyStarted, failed };
};
