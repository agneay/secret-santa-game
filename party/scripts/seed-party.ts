/**
 * Development seed utility for Milestone 1 WebSocket testing.
 *
 * Defaults to DRY-RUN (prints the planned DynamoDB item structure without calling AWS).
 * Pass `--write-aws --table <PartyStateTableName> --region <Region>` to write to AWS.
 */
import { randomBytes } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { DynamoDBDocumentClient, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { partyKeys } from '../lambda/shared/dynamodb';
import type { GroupPartyItem, PartyMetaItem, PlayerItem } from '../lambda/shared/types';
import { validateId } from '../lambda/shared/validation';
import { generateJoinToken, hashJoinToken } from '../lambda/utils/token-hash';

export interface SeedOptions {
  groupId: string;
  userId: string;
  partyId?: string;
  ttlHours?: number;
  now?: Date;
}

export interface SeedResult {
  partyId: string;
  groupId: string;
  userId: string;
  rawJoinToken: string;
  expiresAt: number;
  items: [GroupPartyItem, PartyMetaItem, PlayerItem];
}

export function buildSeedRecords(options: SeedOptions): SeedResult {
  const groupId = validateId(options.groupId, 'groupId');
  const userId = validateId(options.userId, 'userId');
  const partyId = options.partyId ? validateId(options.partyId, 'partyId') : `pty-${randomBytes(6).toString('hex')}`;
  const nowDate = options.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const ttlHours = options.ttlHours ?? 4;
  const expiresAt = Math.floor(nowDate.getTime() / 1000) + ttlHours * 3600;

  const rawJoinToken = generateJoinToken();
  const tokenHash = hashJoinToken(rawJoinToken);

  const groupItem: GroupPartyItem = {
    ...partyKeys.groupParty(groupId),
    groupId,
    partyId,
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt,
  };

  const metaItem: PartyMetaItem = {
    ...partyKeys.partyMeta(partyId),
    partyId,
    groupId,
    status: 'LOBBY',
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt,
  };

  const playerItem: PlayerItem = {
    ...partyKeys.player(partyId, userId),
    partyId,
    groupId,
    userId,
    tokenHash,
    connectionStatus: 'PENDING',
    createdAt: nowIso,
    updatedAt: nowIso,
    expiresAt,
  };

  return {
    partyId,
    groupId,
    userId,
    rawJoinToken,
    expiresAt,
    items: [groupItem, metaItem, playerItem],
  };
}

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main(): Promise<void> {
  const groupId = readArg('--group') ?? '';
  const userId = readArg('--user') ?? '';
  const partyId = readArg('--party');
  const writeAws = hasFlag('--write-aws');
  const tableName = readArg('--table');
  const region = readArg('--region');
  const profile = readArg('--profile');

  if (!groupId || !userId) {
    console.error(
      'Usage: npm run seed -- --group <groupId> --user <userId> [--party <partyId>] ' +
        '[--write-aws --table <PartyStateTable> --region <aws-region> [--profile <aws-profile>]]',
    );
    process.exit(2);
  }

  const seeded = buildSeedRecords({ groupId, userId, partyId });

  if (!writeAws) {
    console.log('DRY RUN (no AWS writes performed). Pass --write-aws --table <name> --region <region> to persist.');
    console.log(`partyId=${seeded.partyId} groupId=${seeded.groupId} userId=${seeded.userId} expiresAt=${seeded.expiresAt}`);
    console.log('[DEV CREDENTIAL - DO NOT COMMIT OR LOG IN PROD] rawJoinToken:', seeded.rawJoinToken);
    return;
  }

  if (!tableName || !region) {
    console.error('--write-aws requires both --table <PartyStateTableName> and --region <aws-region>');
    process.exit(2);
  }

  const credentials = defaultProvider(profile ? { profile } : {});
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region, credentials }), {
    marshallOptions: { removeUndefinedValues: true },
  });

  await ddb.send(
    new TransactWriteCommand({
      TransactItems: seeded.items.map((Item) => ({ Put: { TableName: tableName, Item } })),
    }),
  );

  console.log(`Seeded development party records into ${tableName} (${region}).`);
  console.log(`partyId=${seeded.partyId} groupId=${seeded.groupId} userId=${seeded.userId} expiresAt=${seeded.expiresAt}`);
  console.log('[DEV CREDENTIAL - ONE-TIME OUTPUT, DO NOT COMMIT] rawJoinToken:', seeded.rawJoinToken);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Seed failed: ${(err as Error).message}`);
    process.exit(1);
  });
}
