import { RemovalPolicy } from 'aws-cdk-lib';
import { RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export type Stage = 'sandbox' | 'demo';

const REGION_RE = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;
const ACCOUNT_RE = /^\d{12}$/;

export interface PartyStageConfig {
  stage: Stage;
  isDemo: boolean;
  region: string;
  account?: string;
  stackPrefix: string;
  removalPolicy: RemovalPolicy;
  deletionProtection: boolean;
  logRetention: RetentionDays;
}

/**
 * Reads and validates CDK stage configuration.
 * Account C's fixed project region is not yet confirmed in docs/integration-contracts.md,
 * so callers must supply `-c region=<aws-region>` (or `CDK_DEFAULT_REGION`) explicitly.
 * Never defaults silently to `us-east-1`.
 */
export function readStageConfig(scope: Construct): PartyStageConfig {
  const get = (key: string): string => String(scope.node.tryGetContext(key) ?? '').trim();

  const stage = get('stage') || 'sandbox';
  if (stage !== 'sandbox' && stage !== 'demo') {
    throw new Error(`Invalid stage "${stage}". Allowed values are "sandbox" or "demo".`);
  }

  const region = get('region') || (process.env.CDK_DEFAULT_REGION ?? '').trim();
  if (!region) {
    throw new Error(
      'Missing AWS region. Account C\'s fixed project region is not confirmed yet; ' +
        'pass `-c region=<aws-region>` (for example, `-c region=ap-south-1` for local synth) or set CDK_DEFAULT_REGION.',
    );
  }
  if (!REGION_RE.test(region)) {
    throw new Error(`Invalid AWS region "${region}". Expected a region such as "ap-south-1" or "us-east-1".`);
  }

  const rawAccount = get('account') || (process.env.CDK_DEFAULT_ACCOUNT ?? '').trim();
  if (rawAccount && !ACCOUNT_RE.test(rawAccount)) {
    throw new Error(`Invalid AWS account ID "${rawAccount}". Expected a 12-digit numeric AWS account ID.`);
  }

  const isDemo = stage === 'demo';
  return {
    stage,
    isDemo,
    region,
    account: rawAccount || undefined,
    stackPrefix: `SecretSanta-${stage}-Party`,
    removalPolicy: isDemo ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    deletionProtection: isDemo,
    logRetention: isDemo ? RetentionDays.ONE_MONTH : RetentionDays.ONE_WEEK,
  };
}
