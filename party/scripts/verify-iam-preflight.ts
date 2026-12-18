import { execFileSync } from 'child_process';

export const ADMIN_ACCESS_ARN = 'arn:aws:iam::aws:policy/AdministratorAccess';
export const DEFAULT_CFN_EXEC_POLICY_NAME = 'SecretSantaPartyCfnExecPolicy';
export const PARTY_RUNTIME_ROLE_NAME_RE = /^SecretSanta-(?:sandbox|demo)-Party-/;

export interface AttachedPolicyRef {
  PolicyName?: string;
  PolicyArn?: string;
}

export interface RoleSummaryRef {
  RoleName?: string;
  Arn?: string;
  PermissionsBoundary?: {
    PermissionsBoundaryArn?: string;
  };
}

export interface BootstrapCheckResult {
  ok: boolean;
  roleName: string;
  hasAdminAccess: boolean;
  hasExpectedExecPolicy: boolean;
  unexpectedPolicies: string[];
  inlinePolicyNames: string[];
  reasons: string[];
}

export interface UnboundedRoleFinding {
  roleName: string;
  arn: string;
  actualBoundaryArn?: string;
  reason: string;
}

export interface PreflightCliArgs {
  accountId: string;
  region: string;
  profile: string;
  qualifier: string;
  expectedExecPolicyArn: string;
  expectedBoundaryArn: string;
}

const ACCOUNT_RE = /^\d{12}$/;
const REGION_RE = /^[a-z]{2}(?:-[a-z]+)+-\d+$/;
const POLICY_ARN_RE = /^arn:aws[a-z-]*:iam::\d{12}:policy\/(?!.*[*?])[\w+=,.@-]+(?:\/[\w+=,.@-]+)*$/;

/**
 * Evaluates whether the CDK CloudFormation execution role matches hardened Option A
 * requirements. Read-only analysis only; fails closed on AdministratorAccess or missing policy.
 */
export function inspectCfnExecRoleState(params: {
  roleName: string;
  expectedExecPolicyArn: string;
  attachedPolicies: AttachedPolicyRef[];
  inlinePolicyNames: string[];
}): BootstrapCheckResult {
  const { roleName, expectedExecPolicyArn, attachedPolicies, inlinePolicyNames } = params;
  const attachedArns = attachedPolicies
    .map((p) => p.PolicyArn ?? '')
    .filter(Boolean);

  const hasAdminAccess = attachedArns.includes(ADMIN_ACCESS_ARN);
  const hasExpectedExecPolicy = attachedArns.includes(expectedExecPolicyArn);
  const unexpectedPolicies = attachedArns.filter((arn) => arn !== expectedExecPolicyArn);

  const reasons: string[] = [];
  if (hasAdminAccess) {
    reasons.push(
      `STOP: ${roleName} has ${ADMIN_ACCESS_ARN} attached. Hardened Option A deployment cannot proceed until the bootstrap role is constrained.`,
    );
  }
  if (!hasExpectedExecPolicy) {
    reasons.push(`Missing required hardened CloudFormation execution policy: ${expectedExecPolicyArn}`);
  }
  if (unexpectedPolicies.length > 0 && !(unexpectedPolicies.length === 1 && hasAdminAccess)) {
    reasons.push(`Unexpected extra attached managed policy ARN(s): ${unexpectedPolicies.join(', ')}`);
  }
  if (inlinePolicyNames.length > 0) {
    reasons.push(`Unexpected inline policies on bootstrap execution role: ${inlinePolicyNames.join(', ')}`);
  }

  return {
    ok: !hasAdminAccess && hasExpectedExecPolicy && unexpectedPolicies.length === 0 && inlinePolicyNames.length === 0,
    roleName,
    hasAdminAccess,
    hasExpectedExecPolicy,
    unexpectedPolicies,
    inlinePolicyNames: [...inlinePolicyNames],
    reasons,
  };
}

/**
 * Identifies pre-existing SecretSanta Party runtime roles lacking the expected
 * customer-managed permissions boundary (read-only M-1 precheck).
 */
export function findUnboundedPartyRoles(
  roles: RoleSummaryRef[],
  expectedBoundaryArn: string,
): UnboundedRoleFinding[] {
  const findings: UnboundedRoleFinding[] = [];
  for (const role of roles) {
    const roleName = role.RoleName ?? '';
    if (!PARTY_RUNTIME_ROLE_NAME_RE.test(roleName)) continue;

    const actualBoundaryArn = role.PermissionsBoundary?.PermissionsBoundaryArn;
    if (!actualBoundaryArn) {
      findings.push({
        roleName,
        arn: role.Arn ?? roleName,
        reason: 'Pre-existing Party runtime role has NO PermissionsBoundary; iam:PassRole cannot block passing an existing unbounded role.',
      });
    } else if (actualBoundaryArn !== expectedBoundaryArn) {
      findings.push({
        roleName,
        arn: role.Arn ?? roleName,
        actualBoundaryArn,
        reason: `Pre-existing Party runtime role has unexpected boundary "${actualBoundaryArn}" (expected "${expectedBoundaryArn}").`,
      });
    }
  }
  return findings;
}

export function parsePreflightArgs(argv: string[]): PreflightCliArgs {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) throw new Error(`Unexpected positional argument "${arg}".`);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) throw new Error(`Missing value for flag "${arg}".`);
    values.set(arg, next.trim());
    i++;
  }

  const accountId = values.get('--account') ?? '';
  const region = values.get('--region') ?? 'ap-south-1';
  const profile = values.get('--profile') ?? '';
  const qualifier = values.get('--qualifier') ?? 'hnb659fds';
  const expectedBoundaryArn = values.get('--boundary-arn') ?? '';
  const expectedExecPolicyArn =
    values.get('--exec-policy-arn') ??
    (accountId ? `arn:aws:iam::${accountId}:policy/${DEFAULT_CFN_EXEC_POLICY_NAME}` : '');

  if (!ACCOUNT_RE.test(accountId)) {
    throw new Error('Pass --account <12-digit-aws-account-id>.');
  }
  if (!REGION_RE.test(region)) {
    throw new Error(`Invalid AWS region "${region}".`);
  }
  if (!profile) {
    throw new Error('Pass --profile <aws-login-profile>.');
  }
  if (!POLICY_ARN_RE.test(expectedBoundaryArn)) {
    throw new Error(`Invalid customer-managed policy ARN for --boundary-arn: "${expectedBoundaryArn}".`);
  }
  if (!POLICY_ARN_RE.test(expectedExecPolicyArn)) {
    throw new Error(`Invalid customer-managed policy ARN for --exec-policy-arn: "${expectedExecPolicyArn}".`);
  }

  return {
    accountId,
    region,
    profile,
    qualifier,
    expectedExecPolicyArn,
    expectedBoundaryArn,
  };
}

function runAwsReadJson<T>(args: string[]): T {
  const out = execFileSync('aws', [...args, '--output', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(out) as T;
}

async function main(): Promise<void> {
  const opts = parsePreflightArgs(process.argv.slice(2));
  const cfnExecRoleName = `cdk-${opts.qualifier}-cfn-exec-role-${opts.accountId}-${opts.region}`;

  const caller = runAwsReadJson<{ Arn?: string; Account?: string }>([
    'sts',
    'get-caller-identity',
    '--profile',
    opts.profile,
  ]);
  if (caller.Account && caller.Account !== opts.accountId) {
    throw new Error(`Active profile account (${caller.Account}) differs from --account (${opts.accountId}).`);
  }
  if ((caller.Arn ?? '').endsWith(':root')) {
    throw new Error('Refusing preflight under root identity; authenticate with your `aws login` profile.');
  }

  const attached = runAwsReadJson<{ AttachedPolicies?: AttachedPolicyRef[] }>([
    'iam',
    'list-attached-role-policies',
    '--role-name',
    cfnExecRoleName,
    '--profile',
    opts.profile,
  ]);
  const inline = runAwsReadJson<{ PolicyNames?: string[] }>([
    'iam',
    'list-role-policies',
    '--role-name',
    cfnExecRoleName,
    '--profile',
    opts.profile,
  ]);
  const bootstrapCheck = inspectCfnExecRoleState({
    roleName: cfnExecRoleName,
    expectedExecPolicyArn: opts.expectedExecPolicyArn,
    attachedPolicies: attached.AttachedPolicies ?? [],
    inlinePolicyNames: inline.PolicyNames ?? [],
  });

  // Verify customer-managed boundary policy exists (read-only).
  let boundaryExists = true;
  try {
    runAwsReadJson<{ Policy?: { Arn?: string } }>([
      'iam',
      'get-policy',
      '--policy-arn',
      opts.expectedBoundaryArn,
      '--profile',
      opts.profile,
    ]);
  } catch {
    boundaryExists = false;
  }

  // Read-only check for pre-existing unbounded SecretSanta-*-Party-* roles (M-1).
  const listed = runAwsReadJson<{ Roles?: Array<{ RoleName?: string; Arn?: string }> }>([
    'iam',
    'list-roles',
    '--profile',
    opts.profile,
  ]);
  const detailedPartyRoles: RoleSummaryRef[] = [];
  for (const r of listed.Roles ?? []) {
    if (!r.RoleName || !PARTY_RUNTIME_ROLE_NAME_RE.test(r.RoleName)) continue;
    const detail = runAwsReadJson<{ Role?: RoleSummaryRef }>([
      'iam',
      'get-role',
      '--role-name',
      r.RoleName,
      '--profile',
      opts.profile,
    ]);
    if (detail.Role) detailedPartyRoles.push(detail.Role);
  }
  const unboundedRoles = findUnboundedPartyRoles(detailedPartyRoles, opts.expectedBoundaryArn);

  console.log(`Bootstrap role inspected (read-only): ${cfnExecRoleName}`);
  console.log(`Boundary policy present (${opts.expectedBoundaryArn}): ${boundaryExists}`);
  console.log(`Pre-existing matching Party roles inspected: ${detailedPartyRoles.length}`);
  console.log(
    'NOTE: Passing read-only IAM preflight is a prerequisite check only, NOT proof of live runtime AWS enforcement.',
  );

  let failed = false;
  if (!bootstrapCheck.ok) {
    failed = true;
    for (const reason of bootstrapCheck.reasons) console.error(`ERROR: ${reason}`);
  }
  if (!boundaryExists) {
    failed = true;
    console.error(`ERROR: Customer-managed permissions boundary does not exist yet: ${opts.expectedBoundaryArn}`);
  }
  for (const finding of unboundedRoles) {
    failed = true;
    console.error(`ERROR: Unbounded pre-existing role ${finding.roleName} (${finding.arn}): ${finding.reason}`);
  }

  if (failed) {
    process.exit(1);
  }
  console.log('READ-ONLY PREFLIGHT PASSED (no AWS resources were modified).');
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Preflight check failed: ${(err as Error).message}`);
    process.exit(1);
  });
}
