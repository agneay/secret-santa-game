import { App, RemovalPolicy } from 'aws-cdk-lib';
import { RetentionDays } from 'aws-cdk-lib/aws-logs';
import { afterEach, describe, expect, it } from 'vitest';
import { readStageConfig } from '../lib/config';

const origRegion = process.env.CDK_DEFAULT_REGION;
const origAccount = process.env.CDK_DEFAULT_ACCOUNT;

afterEach(() => {
  if (origRegion === undefined) delete process.env.CDK_DEFAULT_REGION;
  else process.env.CDK_DEFAULT_REGION = origRegion;
  if (origAccount === undefined) delete process.env.CDK_DEFAULT_ACCOUNT;
  else process.env.CDK_DEFAULT_ACCOUNT = origAccount;
});

describe('readStageConfig', () => {
  it('parses a valid sandbox configuration', () => {
    const app = new App({ context: { stage: 'sandbox', region: 'ap-south-1' } });
    const cfg = readStageConfig(app);
    expect(cfg).toEqual({
      stage: 'sandbox',
      isDemo: false,
      region: 'ap-south-1',
      account: undefined,
      mock: false,
      callerRoleArns: [],
      leaderboardCallerRoleArns: [],
      permissionsBoundaryArn: undefined,
      stackPrefix: 'SecretSanta-sandbox-Party',
      removalPolicy: RemovalPolicy.DESTROY,
      deletionProtection: false,
      logRetention: RetentionDays.ONE_WEEK,
    });
  });

  it('parses a valid demo configuration with account ID, cross-account role ARNs, and permissions boundary ARN', () => {
    const roleA = 'arn:aws:iam::111122223333:role/RevealWorkflowRole';
    const roleB = 'arn:aws:iam::444455556666:role/AppSyncLeaderboardRole';
    const boundaryArn = 'arn:aws:iam::123456789012:policy/SecretSantaPartyRuntimeBoundary';
    const app = new App({
      context: {
        stage: 'demo',
        region: 'us-east-1',
        account: '123456789012',
        mock: 'true',
        callerRoleArns: roleA,
        leaderboardCallerRoleArns: roleB,
        permissionsBoundaryArn: boundaryArn,
      },
    });
    const cfg = readStageConfig(app);
    expect(cfg).toEqual({
      stage: 'demo',
      isDemo: true,
      region: 'us-east-1',
      account: '123456789012',
      mock: true,
      callerRoleArns: [roleA],
      leaderboardCallerRoleArns: [roleB],
      permissionsBoundaryArn: boundaryArn,
      stackPrefix: 'SecretSanta-demo-Party',
      removalPolicy: RemovalPolicy.RETAIN,
      deletionProtection: true,
      logRetention: RetentionDays.ONE_MONTH,
    });
  });

  it('fails safely when region is missing and never defaults to us-east-1', () => {
    delete process.env.CDK_DEFAULT_REGION;
    const app = new App({ context: { stage: 'sandbox' } });
    expect(() => readStageConfig(app)).toThrow(/Missing AWS region/);
  });

  it('rejects unsupported stages including prod', () => {
    const app = new App({ context: { stage: 'prod', region: 'ap-south-1' } });
    expect(() => readStageConfig(app)).toThrow(/Invalid stage "prod"/);
  });

  it('rejects invalid region, account, and callerRoleArn formats', () => {
    expect(() => readStageConfig(new App({ context: { region: 'invalid-region' } }))).toThrow(/Invalid AWS region/);
    expect(() => readStageConfig(new App({ context: { region: 'ap-south-1', account: '12345' } }))).toThrow(
      /Invalid AWS account ID/,
    );
    expect(() =>
      readStageConfig(new App({ context: { region: 'ap-south-1', callerRoleArns: 'not-an-arn' } })),
    ).toThrow(/Invalid IAM role ARN/);
    expect(() =>
      readStageConfig(
        new App({
          context: {
            region: 'ap-south-1',
            permissionsBoundaryArn: 'arn:aws:iam::aws:policy/AdministratorAccess',
          },
        }),
      ),
    ).toThrow(/Invalid IAM permissions boundary policy ARN/);
    expect(() =>
      readStageConfig(
        new App({
          context: {
            region: 'ap-south-1',
            permissionsBoundaryArn: 'arn:aws:iam::123456789012:policy/Wild*',
          },
        }),
      ),
    ).toThrow(/Invalid IAM permissions boundary policy ARN/);
    expect(() =>
      readStageConfig(
        new App({
          context: {
            region: 'ap-south-1',
            permissionsBoundaryArn: 'arn:aws:iam::123456789012:role/NotAPolicy',
          },
        }),
      ),
    ).toThrow(/Invalid IAM permissions boundary policy ARN/);
  });
});
