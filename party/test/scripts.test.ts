import { describe, expect, it } from 'vitest';
import { hashJoinToken } from '../lambda/utils/token-hash';
import { buildSeedRecords, parseSeedCliArgs } from '../scripts/seed-party';
import { buildConnectionUrl } from '../scripts/websocket-client';

describe('seed-party utility', () => {
  it('creates distinct secure tokens and conditional Put items for multiple users', () => {
    const seeded = buildSeedRecords({
      groupId: 'g-multi',
      userIds: ['u-1', 'u-2', 'u-3'],
      partyId: 'pty-fixed',
    });

    expect(seeded.players).toHaveLength(3);
    const tokens = new Set(seeded.players.map((p) => p.rawJoinToken));
    expect(tokens.size).toBe(3);

    // Group, Meta, and 3 Players all use attribute_not_exists(PK) conditional puts.
    expect(seeded.transactItems).toHaveLength(5);
    for (const item of seeded.transactItems) {
      expect(item.Put?.ConditionExpression).toBe('attribute_not_exists(PK)');
    }
    expect(JSON.stringify(seeded.transactItems)).not.toContain(seeded.players[0].rawJoinToken);
    expect(JSON.stringify(seeded.transactItems)).toContain(hashJoinToken(seeded.players[0].rawJoinToken));
  });

  it('rejects duplicate user IDs', () => {
    expect(() =>
      buildSeedRecords({ groupId: 'g-1', userIds: ['u-1', 'u-2', 'u-1'] }),
    ).toThrow(/Duplicate userId/);
  });

  it('supports --add-players mode without overwriting GROUP# or META records', () => {
    const seeded = buildSeedRecords({
      groupId: 'g-existing',
      partyId: 'pty-existing',
      userIds: ['u-3', 'u-4'],
      addPlayers: true,
    });

    expect(seeded.transactItems).toHaveLength(3);
    expect(seeded.transactItems[0].ConditionCheck).toMatchObject({
      Key: { PK: 'PARTY#pty-existing', SK: 'META' },
      ConditionExpression: 'attribute_exists(PK) AND groupId = :gid',
    });
    expect(seeded.transactItems[1].Put?.ConditionExpression).toBe('attribute_not_exists(PK)');
    expect(seeded.transactItems[2].Put?.ConditionExpression).toBe('attribute_not_exists(PK)');
  });

  it('validates CLI arguments safely and preserves dry-run by default', () => {
    const dry = parseSeedCliArgs(['--group', 'g-1', '--users', 'u-1,u-2']);
    expect(dry.writeAws).toBe(false);
    expect(dry.userIds).toEqual(['u-1', 'u-2']);

    expect(() => parseSeedCliArgs(['--users', 'u-1'])).toThrow(/groupId/);
    expect(() => parseSeedCliArgs(['--group', 'g-1'])).toThrow(/At least one user ID/);
    expect(() => parseSeedCliArgs(['--group', 'g-1', '--users', 'u-1', '--add-players'])).toThrow(
      /--add-players requires/,
    );
    expect(() => parseSeedCliArgs(['--group', 'g-1', '--users', 'u-1', '--write-aws'])).toThrow(
      /--write-aws requires/,
    );

    const live = parseSeedCliArgs([
      '--group',
      'g-1',
      '--users',
      'u-1,u-2',
      '--write-aws',
      '--table',
      'PartyState',
      '--region',
      'ap-south-1',
      '--profile',
      'dev',
    ]);
    expect(live).toMatchObject({
      writeAws: true,
      tableName: 'PartyState',
      region: 'ap-south-1',
      profile: 'dev',
    });
  });
});

describe('websocket-client URL builder', () => {
  it('constructs wss:// URL with party and token query parameters and rejects non-ws protocols', () => {
    expect(buildConnectionUrl('wss://abc.execute-api.ap-south-1.amazonaws.com/prod/', 'pty-1', 'tok-123')).toBe(
      'wss://abc.execute-api.ap-south-1.amazonaws.com/prod?party=pty-1&token=tok-123',
    );
    expect(() => buildConnectionUrl('https://example.com/prod', 'pty-1', 'tok-123')).toThrow(
      /Expected ws:\/\/ or wss:\/\//,
    );
  });
});
