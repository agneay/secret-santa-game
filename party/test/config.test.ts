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
      stackPrefix: 'SecretSanta-sandbox-Party',
      removalPolicy: RemovalPolicy.DESTROY,
      deletionProtection: false,
      logRetention: RetentionDays.ONE_WEEK,
    });
  });

  it('parses a valid demo configuration with account ID', () => {
    const app = new App({ context: { stage: 'demo', region: 'us-east-1', account: '670163018229' } });
    const cfg = readStageConfig(app);
    expect(cfg).toEqual({
      stage: 'demo',
      isDemo: true,
      region: 'us-east-1',
      account: '670163018229',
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

  it('rejects invalid region and invalid account formats', () => {
    expect(() => readStageConfig(new App({ context: { region: 'invalid-region' } }))).toThrow(/Invalid AWS region/);
    expect(() => readStageConfig(new App({ context: { region: 'ap-south-1', account: '12345' } }))).toThrow(
      /Invalid AWS account ID/,
    );
  });
});
