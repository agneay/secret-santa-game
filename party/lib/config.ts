import { RemovalPolicy } from 'aws-cdk-lib';
import { RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export type Stage = 'sandbox' | 'demo';

const REGION_RE = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;
const ACCOUNT_RE = /^\d{12}$/;
const ROLE_ARN_RE = /^arn:aws[a-z-]*:iam::\d{12}:role\/(?!.*[*?])[\w+=,.@-]+(?:\/[\w+=,.@-]+)*$/;
const POLICY_ARN_RE = /^arn:aws[a-z-]*:iam::(\d{12}):policy\/(?!.*[*?])[\w+=,.@-]+(?:\/[\w+=,.@-]+)*$/;

export interface PartyStageConfig {
  stage: Stage;
  isDemo: boolean;
  region: string;
  account?: string;
  mock: boolean;
  callerRoleArns: string[];
  leaderboardCallerRoleArns: string[];
  permissionsBoundaryArn?: string;
  allowUnboundedSandbox: boolean;
  stackPrefix: string;
  removalPolicy: RemovalPolicy;
  deletionProtection: boolean;
  logRetention: RetentionDays;
}

function parseRoleArnList(raw: string, keyName: string): string[] {
  if (!raw) return [];
  const arns = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const arn of arns) {
    if (!ROLE_ARN_RE.test(arn)) {
      throw new Error(`Invalid IAM role ARN "${arn}" in ${keyName}. Expected arn:aws:iam::<12-digit-account>:role/<name>.`);
    }
  }
  return arns;
}

/**
 * Reads and validates CDK stage configuration.
 * Account C's fixed project region is configured as `ap-south-1` (Asia Pacific – Mumbai) in
 * `party/cdk.json` and `docs/integration-contracts.md`; callers may override via `-c region=...`
 * (or `CDK_DEFAULT_REGION`), and `config.ts` never defaults silently to `us-east-1`.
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

  const callerRoleArns = parseRoleArnList(get('callerRoleArns'), 'callerRoleArns');
  const explicitLeaderboardRoles = parseRoleArnList(get('leaderboardCallerRoleArns'), 'leaderboardCallerRoleArns');
  const leaderboardCallerRoleArns = explicitLeaderboardRoles.length ? explicitLeaderboardRoles : callerRoleArns;

  const isDemo = stage === 'demo';
  const allowUnboundedSandbox = get('allowUnboundedSandbox') === 'true';
  if (isDemo && allowUnboundedSandbox) {
    throw new Error(
      'Unbounded IAM mode (allowUnboundedSandbox=true) is prohibited for stage "demo". ' +
        'Supply -c permissionsBoundaryArn=arn:aws:iam::<12-digit-account>:policy/<policy-name>.',
    );
  }

  const rawPermissionsBoundaryArn = get('permissionsBoundaryArn');
  if (rawPermissionsBoundaryArn) {
    const match = POLICY_ARN_RE.exec(rawPermissionsBoundaryArn);
    if (!match) {
      throw new Error(
        `Invalid IAM permissions boundary policy ARN "${rawPermissionsBoundaryArn}" in permissionsBoundaryArn. ` +
          'Expected customer-managed policy ARN arn:aws:iam::<12-digit-account>:policy/<policy-name>.',
      );
    }
    const boundaryAccount = match[1];
    if (rawAccount && boundaryAccount !== rawAccount) {
      throw new Error(
        `Permissions boundary account ID "${boundaryAccount}" in permissionsBoundaryArn does not match configured deployment account "${rawAccount}".`,
      );
    }
  } else if (isDemo) {
    throw new Error(
      'Missing IAM permissions boundary ARN for stage "demo". ' +
        'Demo deployments are fail-closed; supply -c permissionsBoundaryArn=arn:aws:iam::<12-digit-account>:policy/<policy-name>.',
    );
  } else if (!allowUnboundedSandbox) {
    throw new Error(
      'Missing IAM permissions boundary ARN. Account C synthesizes fail-closed by default; ' +
        'supply -c permissionsBoundaryArn=arn:aws:iam::<12-digit-account>:policy/<policy-name> ' +
        '(or explicitly opt into unbounded sandbox synthesis with -c allowUnboundedSandbox=true).',
    );
  }

  return {
    stage,
    isDemo,
    region,
    account: rawAccount || undefined,
    mock: get('mock') === 'true',
    callerRoleArns,
    leaderboardCallerRoleArns,
    permissionsBoundaryArn: rawPermissionsBoundaryArn || undefined,
    allowUnboundedSandbox,
    stackPrefix: `SecretSanta-${stage}-Party`,
    removalPolicy: isDemo ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    deletionProtection: isDemo,
    logRetention: isDemo ? RetentionDays.ONE_MONTH : RetentionDays.ONE_WEEK,
  };
}
