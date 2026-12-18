import { App } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { describe, it } from 'vitest';
import { readStageConfig } from '../lib/config';
import { PartyDataStack } from '../lib/party-data-stack';

function synthDataStack(stage: 'sandbox' | 'demo') {
  const app = new App({
    context: {
      stage,
      region: 'ap-south-1',
      permissionsBoundaryArn: 'arn:aws:iam::123456789012:policy/SecretSantaPartyRuntimeBoundary',
    },
  });
  const config = readStageConfig(app);
  const stack = new PartyDataStack(app, `${config.stackPrefix}-Data`, {
    env: { region: config.region },
    config,
    terminationProtection: config.deletionProtection,
  });
  return Template.fromStack(stack);
}

describe('PartyDataStack DynamoDB definitions', () => {
  it('defines PartyState and Leaderboard tables with PAY_PER_REQUEST, keys, TTL, and outputs in sandbox', () => {
    const template = synthDataStack('sandbox');

    template.resourceCountIs('AWS::DynamoDB::Table', 2);

    template.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Delete',
      Properties: {
        TableName: 'SecretSanta-sandbox-Party-State',
        BillingMode: 'PAY_PER_REQUEST',
        DeletionProtectionEnabled: false,
        KeySchema: [
          { AttributeName: 'PK', KeyType: 'HASH' },
          { AttributeName: 'SK', KeyType: 'RANGE' },
        ],
        AttributeDefinitions: Match.arrayWith([
          { AttributeName: 'PK', AttributeType: 'S' },
          { AttributeName: 'SK', AttributeType: 'S' },
        ]),
        TimeToLiveSpecification: {
          AttributeName: 'expiresAt',
          Enabled: true,
        },
      },
    });

    template.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Delete',
      Properties: {
        TableName: 'SecretSanta-sandbox-Party-Leaderboard',
        BillingMode: 'PAY_PER_REQUEST',
        DeletionProtectionEnabled: false,
        KeySchema: [
          { AttributeName: 'groupId', KeyType: 'HASH' },
          { AttributeName: 'userId', KeyType: 'RANGE' },
        ],
      },
    });

    template.hasOutput('PartyStateTableName', {});
    template.hasOutput('LeaderboardTableName', {});
  });

  it('protects and retains tables in demo stage', () => {
    const template = synthDataStack('demo');

    template.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Retain',
      Properties: {
        TableName: 'SecretSanta-demo-Party-State',
        DeletionProtectionEnabled: true,
        PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      },
    });

    template.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Retain',
      Properties: {
        TableName: 'SecretSanta-demo-Party-Leaderboard',
        DeletionProtectionEnabled: true,
        PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      },
    });
  });
});
