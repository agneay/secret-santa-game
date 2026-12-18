import { App, RemovalPolicy } from 'aws-cdk-lib';
import { RetentionDays } from 'aws-cdk-lib/aws-logs';
import { afterEach, describe, expect, it } from 'vitest';
import { readStageConfig } from '../lib/config';

const origRegion = process.env.CDK_DEFAULT_REGION;
const origAccount = process.env.CDK_DEFAULT_ACCOUNT;
const BOUNDARY_ARN = 'arn:aws:iam::123456789012:policy/SecretSantaPartyRuntimeBoundary';

afterEach(() => {
  if (origRegion === undefined) delete process.env.CDK_DEFAULT_REGION;
  else process.env.CDK_DEFAULT_REGION = origRegion;
  if (origAccount === undefined) delete process.env.CDK_DEFAULT_ACCOUNT;
  else process.env.CDK_DEFAULT_ACCOUNT = origAccount;
});

describe('readStageConfig', () => {
  it('parses a valid hardened sandbox configuration with permissionsBoundaryArn', () => {
    const app = new App({
      context: {
        stage: 'sandbox',
        region: 'ap-south-1',
        permissionsBoundaryArn: BOUNDARY_ARN,
      },
    });
    const cfg = readStageConfig(app);
    expect(cfg).toEqual({
      stage: 'sandbox',
      isDemo: false,
      region: 'ap-south-1',
      account: undefined,
      mock: false,
      callerRoleArns: [],
      leaderboardCallerRoleArns: [],
      permissionsBoundaryArn: BOUNDARY_ARN,
      allowUnboundedSandbox: false,
      stackPrefix: 'SecretSanta-sandbox-Party',
      removalPolicy: RemovalPolicy.DESTROY,
      deletionProtection: false,
      logRetention: RetentionDays.ONE_WEEK,
    });
  });

  it('fails closed when permissionsBoundaryArn is missing in sandbox or demo, and allows explicit sandbox opt-in only', () => {
    expect(() =>
      readStageConfig(new App({ context: { stage: 'sandbox', region: 'ap-south-1' } })),
    ).toThrow(/Missing IAM permissions boundary ARN/);

    expect(() =>
      readStageConfig(new App({ context: { stage: 'demo', region: 'ap-south-1' } })),
    ).toThrow(/Missing IAM permissions boundary ARN for stage "demo"/);

    // Explicit opt-in works strictly for sandbox:
    const unboundedSandbox = readStageConfig(
      new App({
        context: {
          stage: 'sandbox',
          region: 'ap-south-1',
          allowUnboundedSandbox: 'true',
        },
      }),
    );
    expect(unboundedSandbox.permissionsBoundaryArn).toBeUndefined();
    expect(unboundedSandbox.allowUnboundedSandbox).toBe(true);

    // Demo stage ALWAYS prohibits allowUnboundedSandbox=true (even if boundary ARN is also set):
    expect(() =>
      readStageConfig(
        new App({
          context: {
            stage: 'demo',
            region: 'ap-south-1',
            allowUnboundedSandbox: 'true',
          },
        }),
      ),
    ).toThrow(/Unbounded IAM mode.*prohibited for stage "demo"/);

    expect(() =>
      readStageConfig(
        new App({
          context: {
            stage: 'demo',
            region: 'ap-south-1',
            permissionsBoundaryArn: BOUNDARY_ARN,
            allowUnboundedSandbox: 'true',
          },
        }),
      ),
    ).toThrow(/Unbounded IAM mode.*prohibited for stage "demo"/);
  });

  it('parses a valid demo configuration with matching account ID, cross-account role ARNs, and pathed boundary ARN', () => {
    const roleA = 'arn:aws:iam::111122223333:role/RevealWorkflowRole';
    const roleB = 'arn:aws:iam::444455556666:role/team/AppSyncLeaderboardRole';
    const pathedBoundary = 'arn:aws:iam::123456789012:policy/secret-santa/RuntimeBoundary';
    const app = new App({
      context: {
        stage: 'demo',
        region: 'us-east-1',
        account: '123456789012',
        mock: 'true',
        callerRoleArns: roleA,
        leaderboardCallerRoleArns: roleB,
        permissionsBoundaryArn: pathedBoundary,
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
      permissionsBoundaryArn: pathedBoundary,
      allowUnboundedSandbox: false,
      stackPrefix: 'SecretSanta-demo-Party',
      removalPolicy: RemovalPolicy.RETAIN,
      deletionProtection: true,
      logRetention: RetentionDays.ONE_MONTH,
    });
  });

  it('fails safely when region is missing and rejects unsupported stages', () => {
    delete process.env.CDK_DEFAULT_REGION;
    expect(() =>
      readStageConfig(
        new App({ context: { stage: 'sandbox', permissionsBoundaryArn: BOUNDARY_ARN } }),
      ),
    ).toThrow(/Missing AWS region/);

    expect(() =>
      readStageConfig(
        new App({ context: { stage: 'prod', region: 'ap-south-1', permissionsBoundaryArn: BOUNDARY_ARN } }),
      ),
    ).toThrow(/Invalid stage "prod"/);
  });

  it('rejects invalid region, account, wildcard role ARNs, mismatched boundary accounts, and malformed boundary ARNs', () => {
    expect(() =>
      readStageConfig(
        new App({ context: { region: 'invalid-region', permissionsBoundaryArn: BOUNDARY_ARN } }),
      ),
    ).toThrow(/Invalid AWS region/);

    expect(() =>
      readStageConfig(
        new App({ context: { region: 'ap-south-1', account: '12345', permissionsBoundaryArn: BOUNDARY_ARN } }),
      ),
    ).toThrow(/Invalid AWS account ID/);

    // Invalid role ARNs (non-ARN, wildcard *, wildcard ?, trailing slash, double slash):
    for (const badRole of [
      'not-an-arn',
      'arn:aws:iam::111122223333:role/Reveal*',
      'arn:aws:iam::111122223333:role/Reveal?',
      'arn:aws:iam::111122223333:role/Reveal/',
      'arn:aws:iam::111122223333:role//Reveal',
    ]) {
      expect(() =>
        readStageConfig(
          new App({
            context: { region: 'ap-south-1', callerRoleArns: badRole, permissionsBoundaryArn: BOUNDARY_ARN },
          }),
        ),
      ).toThrow(/Invalid IAM role ARN/);
    }

    // Mismatched boundary account vs configured deployment account:
    expect(() =>
      readStageConfig(
        new App({
          context: {
            region: 'ap-south-1',
            account: '123456789012',
            permissionsBoundaryArn: 'arn:aws:iam::999999999999:policy/SecretSantaPartyRuntimeBoundary',
          },
        }),
      ),
    ).toThrow(/does not match configured deployment account "123456789012"/);

    // Invalid boundary ARNs (AWS-managed policy, wildcards, trailing slash, empty name, double slash, role ARN):
    for (const badBoundary of [
      'arn:aws:iam::aws:policy/AdministratorAccess',
      'arn:aws:iam::123456789012:policy/Wild*',
      'arn:aws:iam::123456789012:policy/Wild?',
      'arn:aws:iam::123456789012:policy/Boundary/',
      'arn:aws:iam::123456789012:policy/',
      'arn:aws:iam::123456789012:policy//Boundary',
      'arn:aws:iam::123456789012:role/NotAPolicy',
    ]) {
      expect(() =>
        readStageConfig(new App({ context: { region: 'ap-south-1', permissionsBoundaryArn: badBoundary } })),
      ).toThrow(/Invalid IAM permissions boundary policy ARN/);
    }
  });
});
