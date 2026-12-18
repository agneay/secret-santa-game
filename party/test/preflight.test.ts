import { describe, expect, it } from 'vitest';
import {
  ADMIN_ACCESS_ARN,
  findUnboundedPartyRoles,
  inspectCfnExecRoleState,
  parsePreflightArgs,
} from '../scripts/verify-iam-preflight';

const ACCOUNT = '123456789012';
const EXEC_POLICY_ARN = `arn:aws:iam::${ACCOUNT}:policy/SecretSantaPartyCfnExecPolicy`;
const BOUNDARY_ARN = `arn:aws:iam::${ACCOUNT}:policy/SecretSantaPartyRuntimeBoundary`;
const ROLE_NAME = `cdk-hnb659fds-cfn-exec-role-${ACCOUNT}-ap-south-1`;

describe('verify-iam-preflight (read-only bootstrap & pre-existing role checks)', () => {
  it('passes when only the hardened CloudFormation execution policy is attached', () => {
    const res = inspectCfnExecRoleState({
      roleName: ROLE_NAME,
      expectedExecPolicyArn: EXEC_POLICY_ARN,
      attachedPolicies: [{ PolicyName: 'SecretSantaPartyCfnExecPolicy', PolicyArn: EXEC_POLICY_ARN }],
      inlinePolicyNames: [],
    });
    expect(res.ok).toBe(true);
    expect(res.hasAdminAccess).toBe(false);
    expect(res.hasExpectedExecPolicy).toBe(true);
    expect(res.reasons).toEqual([]);
  });

  it('fails and detects AdministratorAccess on the CDK bootstrap execution role', () => {
    const res = inspectCfnExecRoleState({
      roleName: ROLE_NAME,
      expectedExecPolicyArn: EXEC_POLICY_ARN,
      attachedPolicies: [{ PolicyName: 'AdministratorAccess', PolicyArn: ADMIN_ACCESS_ARN }],
      inlinePolicyNames: [],
    });
    expect(res.ok).toBe(false);
    expect(res.hasAdminAccess).toBe(true);
    expect(res.hasExpectedExecPolicy).toBe(false);
    expect(res.reasons.some((r) => r.includes('AdministratorAccess'))).toBe(true);
  });

  it('fails when unexpected extra managed or inline policies exist alongside SecretSantaPartyCfnExecPolicy', () => {
    const res = inspectCfnExecRoleState({
      roleName: ROLE_NAME,
      expectedExecPolicyArn: EXEC_POLICY_ARN,
      attachedPolicies: [
        { PolicyArn: EXEC_POLICY_ARN },
        { PolicyArn: 'arn:aws:iam::aws:policy/IAMFullAccess' },
      ],
      inlinePolicyNames: ['InlineAdmin'],
    });
    expect(res.ok).toBe(false);
    expect(res.unexpectedPolicies).toEqual(['arn:aws:iam::aws:policy/IAMFullAccess']);
    expect(res.inlinePolicyNames).toEqual(['InlineAdmin']);
  });

  it('detects pre-existing SecretSanta Party runtime roles missing or mismatching the boundary while ignoring unrelated roles', () => {
    const findings = findUnboundedPartyRoles(
      [
        {
          RoleName: 'SecretSanta-sandbox-Party-Realtime-ConnectFnServiceRole-ABC',
          Arn: `arn:aws:iam::${ACCOUNT}:role/SecretSanta-sandbox-Party-Realtime-ConnectFnServiceRole-ABC`,
        },
        {
          RoleName: 'SecretSanta-demo-Party-Realtime-TapFnServiceRole-XYZ',
          Arn: `arn:aws:iam::${ACCOUNT}:role/SecretSanta-demo-Party-Realtime-TapFnServiceRole-XYZ`,
          PermissionsBoundary: {
            PermissionsBoundaryArn: `arn:aws:iam::${ACCOUNT}:policy/WrongBoundary`,
          },
        },
        {
          RoleName: 'SecretSanta-sandbox-Party-Realtime-EchoFnServiceRole-OK',
          Arn: `arn:aws:iam::${ACCOUNT}:role/SecretSanta-sandbox-Party-Realtime-EchoFnServiceRole-OK`,
          PermissionsBoundary: {
            PermissionsBoundaryArn: BOUNDARY_ARN,
          },
        },
        {
          RoleName: `cdk-hnb659fds-deploy-role-${ACCOUNT}-ap-south-1`,
          Arn: `arn:aws:iam::${ACCOUNT}:role/cdk-hnb659fds-deploy-role-${ACCOUNT}-ap-south-1`,
        },
      ],
      BOUNDARY_ARN,
    );

    expect(findings).toHaveLength(2);
    expect(findings[0].roleName).toContain('ConnectFnServiceRole');
    expect(findings[0].reason).toContain('iam:PassRole');
    expect(findings[1].roleName).toContain('TapFnServiceRole');
    expect(findings[1].actualBoundaryArn).toBe(`arn:aws:iam::${ACCOUNT}:policy/WrongBoundary`);
  });

  it('validates CLI arguments strictly without defaults for account, profile, or boundary ARN', () => {
    const parsed = parsePreflightArgs([
      '--account',
      ACCOUNT,
      '--region',
      'ap-south-1',
      '--profile',
      'secret-santa-deploy',
      '--boundary-arn',
      BOUNDARY_ARN,
    ]);
    expect(parsed.expectedExecPolicyArn).toBe(EXEC_POLICY_ARN);

    expect(() =>
      parsePreflightArgs(['--account', 'bad', '--profile', 'p', '--boundary-arn', BOUNDARY_ARN]),
    ).toThrow(/12-digit/);
    expect(() =>
      parsePreflightArgs(['--account', ACCOUNT, '--profile', 'p', '--boundary-arn', ADMIN_ACCESS_ARN]),
    ).toThrow(/Invalid customer-managed policy ARN/);
  });
});
