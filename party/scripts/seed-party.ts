/**
 * Development seed utility for Milestone 1 WebSocket testing.
 *
 * Defaults to DRY-RUN (no AWS writes performed).
 * Create a new party with multiple players:
 *   npx tsx scripts/seed-party.ts --group g-dev --users u-1,u-2 --write-aws --table <PartyStateTable> --region <Region>
 * Add players to an existing party without overwriting GROUP# or META:
 *   npx tsx scripts/seed-party.ts --group g-dev --party <partyId> --users u-3 --add-players --write-aws --table <PartyStateTable> --region <Region>
 */
import { randomBytes } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { DynamoDBDocumentClient, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { partyKeys } from '../lambda/shared/dynamodb';
import type { GroupPartyItem, PartyMetaItem, PlayerItem } from '../lambda/shared/types';
import { ValidationError, validateId } from '../lambda/shared/validation';
import { generateJoinToken, hashJoinToken } from '../lambda/utils/token-hash';

export const MAX_PARTY_PLAYERS = 12;

export interface SeedOptions {
  groupId: string;
  userIds: string[];
  partyId?: string;
  addPlayers?: boolean;
  ttlHours?: number;
  now?: Date;
}

export interface SeededPlayer {
  userId: string;
  rawJoinToken: string;
  item: PlayerItem;
}

export interface SeedResult {
  partyId: string;
  groupId: string;
  addPlayers: boolean;
  expiresAt: number;
  groupItem: GroupPartyItem;
  metaItem: PartyMetaItem;
  players: SeededPlayer[];
  transactItems: NonNullable<ConstructorParameters<typeof TransactWriteCommand>[0]['TransactItems']>;
}

export function parseUserIds(singleUser?: string, csvUsers?: string): string[] {
  const combined = [
    ...(singleUser ? [singleUser] : []),
    ...(csvUsers ? csvUsers.split(',') : []),
  ]
    .map((u) => u.trim())
    .filter(Boolean);

  if (combined.length === 0) {
    throw new ValidationError('At least one user ID is required (--users u-1,u-2)');
  }
  if (combined.length > MAX_PARTY_PLAYERS) {
    throw new ValidationError(`At most ${MAX_PARTY_PLAYERS} players are allowed per party`);
  }

  const seen = new Set<string>();
  const validated: string[] = [];
  for (const raw of combined) {
    const id = validateId(raw, 'userId');
    if (seen.has(id)) {
      throw new ValidationError(`Duplicate userId "${id}"`);
    }
    seen.add(id);
    validated.push(id);
  }
  return validated;
}

export function buildSeedRecords(options: SeedOptions): SeedResult {
  const groupId = validateId(options.groupId, 'groupId');
  const userIds = parseUserIds(undefined, options.userIds.join(','));
  const addPlayers = Boolean(options.addPlayers);
  if (addPlayers && !options.partyId) {
    throw new ValidationError('--add-players requires an explicit --party <partyId>');
  }

  const partyId = options.partyId ? validateId(options.partyId, 'partyId') : `pty-${randomBytes(6).toString('hex')}`;
  const nowDate = options.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const ttlHours = options.ttlHours ?? 4;
  const expiresAt = Math.floor(nowDate.getTime() / 1000) + ttlHours * 3600;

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

  const players: SeededPlayer[] = userIds.map((userId) => {
    const rawJoinToken = generateJoinToken();
    const tokenHash = hashJoinToken(rawJoinToken);
    const item: PlayerItem = {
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
    return { userId, rawJoinToken, item };
  });

  const transactItems: SeedResult['transactItems'] = addPlayers
    ? [
        {
          ConditionCheck: {
            TableName: '__TABLE__',
            Key: partyKeys.partyMeta(partyId),
            ConditionExpression: 'attribute_exists(PK) AND groupId = :gid',
            ExpressionAttributeValues: { ':gid': groupId },
          },
        },
        ...players.map((p) => ({
          Put: {
            TableName: '__TABLE__',
            Item: p.item,
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        })),
      ]
    : [
        {
          Put: {
            TableName: '__TABLE__',
            Item: groupItem,
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        {
          Put: {
            TableName: '__TABLE__',
            Item: metaItem,
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        },
        ...players.map((p) => ({
          Put: {
            TableName: '__TABLE__',
            Item: p.item,
            ConditionExpression: 'attribute_not_exists(PK)',
          },
        })),
      ];

  return {
    partyId,
    groupId,
    addPlayers,
    expiresAt,
    groupItem,
    metaItem,
    players,
    transactItems,
  };
}

export interface ParsedSeedCliArgs {
  groupId: string;
  userIds: string[];
  partyId?: string;
  addPlayers: boolean;
  writeAws: boolean;
  tableName?: string;
  region?: string;
  profile?: string;
}

export function parseSeedCliArgs(argv: string[]): ParsedSeedCliArgs {
  const readArg = (flag: string): string | undefined => {
    const idx = argv.indexOf(flag);
    return idx >= 0 ? argv[idx + 1] : undefined;
  };
  const hasFlag = (flag: string): boolean => argv.includes(flag);

  const groupId = validateId(readArg('--group'), 'groupId');
  const userIds = parseUserIds(readArg('--user'), readArg('--users'));
  const rawPartyId = readArg('--party');
  const partyId = rawPartyId ? validateId(rawPartyId, 'partyId') : undefined;
  const addPlayers = hasFlag('--add-players');
  if (addPlayers && !partyId) {
    throw new ValidationError('--add-players requires an explicit --party <partyId>');
  }

  const writeAws = hasFlag('--write-aws');
  const tableName = readArg('--table');
  const region = readArg('--region');
  const profile = readArg('--profile');

  if (writeAws && (!tableName || !region)) {
    throw new ValidationError('--write-aws requires both --table <PartyStateTableName> and --region <aws-region>');
  }

  return { groupId, userIds, partyId, addPlayers, writeAws, tableName, region, profile };
}

function bindTableName(
  items: SeedResult['transactItems'],
  tableName: string,
): SeedResult['transactItems'] {
  return items.map((item) => {
    if (item.Put) return { Put: { ...item.Put, TableName: tableName } };
    if (item.ConditionCheck) return { ConditionCheck: { ...item.ConditionCheck, TableName: tableName } };
    return item;
  });
}

async function main(): Promise<void> {
  let args: ParsedSeedCliArgs;
  try {
    args = parseSeedCliArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Invalid arguments: ${(err as Error).message}`);
    console.error(
      'Usage: npx tsx scripts/seed-party.ts --group <groupId> --users <u-1,u-2> [--party <partyId>] [--add-players] ' +
        '[--write-aws --table <PartyStateTable> --region <aws-region> [--profile <aws-profile>]]',
    );
    process.exit(2);
  }

  const seeded = buildSeedRecords({
    groupId: args.groupId,
    userIds: args.userIds,
    partyId: args.partyId,
    addPlayers: args.addPlayers,
  });

  if (!args.writeAws) {
    console.log('DRY RUN (no AWS writes performed). Pass --write-aws --table <name> --region <region> to persist.');
    console.log(
      `mode=${seeded.addPlayers ? 'add-players' : 'create-party'} partyId=${seeded.partyId} groupId=${seeded.groupId} expiresAt=${seeded.expiresAt}`,
    );
    for (const p of seeded.players) {
      console.log(`[DEV CREDENTIAL - DO NOT COMMIT OR LOG IN PROD] userId=${p.userId} rawJoinToken=${p.rawJoinToken}`);
    }
    return;
  }

  const credentials = defaultProvider(args.profile ? { profile: args.profile } : {});
  const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({ region: args.region, credentials }), {
    marshallOptions: { removeUndefinedValues: true },
  });

  await ddb.send(
    new TransactWriteCommand({
      TransactItems: bindTableName(seeded.transactItems, args.tableName!),
    }),
  );

  console.log(
    `Seeded (${seeded.addPlayers ? 'add-players' : 'create-party'}) into ${args.tableName} (${args.region}).`,
  );
  console.log(`partyId=${seeded.partyId} groupId=${seeded.groupId} expiresAt=${seeded.expiresAt}`);
  for (const p of seeded.players) {
    console.log(`[DEV CREDENTIAL - ONE-TIME OUTPUT, DO NOT COMMIT] userId=${p.userId} rawJoinToken=${p.rawJoinToken}`);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Seed failed: ${(err as Error).message}`);
    process.exit(1);
  });
}
