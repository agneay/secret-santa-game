import * as fs from 'fs';
import * as path from 'path';
import { App, Tags } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { readStageConfig, type Stage } from '../lib/config';
import { PartyDataStack } from '../lib/party-data-stack';
import { PartyRealtimeStack } from '../lib/party-realtime-stack';

function synthStage(stage: Stage, extraContext: Record<string, string> = {}) {
  const app = new App({ context: { stage, region: 'ap-south-1', ...extraContext } });
  const config = readStageConfig(app);
  const env = { region: config.region };
  const data = new PartyDataStack(app, `${config.stackPrefix}-Data`, {
    env,
    config,
    terminationProtection: config.deletionProtection,
  });
  const realtime = new PartyRealtimeStack(app, `${config.stackPrefix}-Realtime`, {
    env,
    config,
    partyStateTable: data.partyStateTable,
    leaderboardTable: data.leaderboardTable,
  });
  Tags.of(app).add('project', 'secret-santa');
  Tags.of(app).add('owner', 'prasanna');
  Tags.of(app).add('stage', config.stage);
  return {
    dataTemplate: Template.fromStack(data),
    realtimeTemplate: Template.fromStack(realtime),
  };
}

let sandboxData: Template;
let sandboxRealtime: Template;
let demoData: Template;
let demoRealtime: Template;
let unboundedSandboxRealtime: Template;
let isolatedLeaderboardRealtime: Template;
const TEST_BOUNDARY_ARN = 'arn:aws:iam::123456789012:policy/SecretSantaPartyRuntimeBoundary';
const TEST_REVEAL_ROLE_ARN = 'arn:aws:iam::111122223333:role/RevealWorkflowRole';
const TEST_LEADERBOARD_ROLE_ARN = 'arn:aws:iam::111122223333:role/LeaderboardResolverRole';

beforeAll(() => {
  ({ dataTemplate: sandboxData, realtimeTemplate: sandboxRealtime } = synthStage('sandbox', {
    callerRoleArns: TEST_REVEAL_ROLE_ARN,
    permissionsBoundaryArn: TEST_BOUNDARY_ARN,
  }));
  ({ dataTemplate: demoData, realtimeTemplate: demoRealtime } = synthStage('demo', {
    callerRoleArns: TEST_REVEAL_ROLE_ARN,
    permissionsBoundaryArn: TEST_BOUNDARY_ARN,
  }));
  ({ realtimeTemplate: unboundedSandboxRealtime } = synthStage('sandbox', {
    allowUnboundedSandbox: 'true',
  }));
  ({ realtimeTemplate: isolatedLeaderboardRealtime } = synthStage('sandbox', {
    callerRoleArns: TEST_REVEAL_ROLE_ARN,
    leaderboardCallerRoleArns: TEST_LEADERBOARD_ROLE_ARN,
    permissionsBoundaryArn: TEST_BOUNDARY_ARN,
  }));
}, 90_000);

describe('PartyRealtimeStack Milestone 2 CDK synthesis', () => {
  it('creates WebSocket API, all 6 routes ($connect, $disconnect, echo, sync, start, tap), REQUEST authorizer, and throttled prod stage', () => {
    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Api', {
      Name: 'SecretSanta-sandbox-Party-WebSocket',
      ProtocolType: 'WEBSOCKET',
      RouteSelectionExpression: '$request.body.action',
    });

    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
      AuthorizerType: 'REQUEST',
      IdentitySource: ['route.request.querystring.party', 'route.request.querystring.token'],
    });

    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: '$connect',
      AuthorizationType: 'CUSTOM',
      AuthorizerId: Match.anyValue(),
    });
    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: '$disconnect' });
    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'echo' });
    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'sync' });
    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'start' });
    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'tap' });

    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: 'prod',
      AutoDeploy: true,
      DefaultRouteSettings: {
        ThrottlingRateLimit: 100,
        ThrottlingBurstLimit: 200,
      },
      Tags: {
        owner: 'prasanna',
        project: 'secret-santa',
        stage: 'sandbox',
      },
    });
  });

  it('defines Step Functions Standard round timer and AWS_IAM Function URLs with parameterized cross-account policy', () => {
    sandboxRealtime.hasResourceProperties('AWS::StepFunctions::StateMachine', {
      StateMachineName: 'SecretSanta-sandbox-Party-RoundTimer',
      StateMachineType: 'STANDARD',
      LoggingConfiguration: {
        IncludeExecutionData: false,
        Level: 'ERROR',
      },
    });
    const smRes = Object.values(sandboxRealtime.findResources('AWS::StepFunctions::StateMachine'))[0];
    const defStr = JSON.stringify(smRes.Properties.DefinitionString);
    expect(defStr).toContain('WaitUntilEndsAt');
    expect(defStr).toContain('FinalizeRound');
    expect(defStr).toContain('RecordFinalizeFailure');
    expect(defStr).toContain('FinalizationFailed');
    expect(defStr).toContain('States.ALL');

    // Both Function URLs use AWS_IAM; zero NONE auth Function URLs exist.
    sandboxRealtime.resourceCountIs('AWS::Lambda::Url', 2);
    const urls = Object.values(sandboxRealtime.findResources('AWS::Lambda::Url'));
    for (const u of urls) {
      expect(u.Properties.AuthType).toBe('AWS_IAM');
    }

    // WebSocketUrl output and CreatePartyFn PARTY_WS_ENDPOINT remain bare wss:// URLs with no query string.
    const realtimeJson = sandboxRealtime.toJSON() as {
      Outputs?: Record<string, { Value?: unknown }>;
    };
    const wsUrlOutputStr = JSON.stringify(realtimeJson.Outputs?.WebSocketUrl?.Value ?? '');
    expect(wsUrlOutputStr).toContain('wss://');
    expect(wsUrlOutputStr).not.toContain('?');
    expect(wsUrlOutputStr).not.toContain('party=');
    const createFn = Object.entries(sandboxRealtime.findResources('AWS::Lambda::Function')).find(([k]) =>
      k.includes('CreatePartyFn'),
    )?.[1];
    const wsEnvStr = JSON.stringify(createFn?.Properties?.Environment?.Variables?.PARTY_WS_ENDPOINT ?? '');
    expect(wsEnvStr).toContain('wss://');
    expect(wsEnvStr).not.toContain('?');
    expect(wsEnvStr).not.toContain('party=');

    // Parameterized Account A caller permission exists without wildcard principals.
    const permissions = Object.values(sandboxRealtime.findResources('AWS::Lambda::Permission'));
    const crossAccountPermissions = permissions.filter(
      (p) => p.Properties.Principal === TEST_REVEAL_ROLE_ARN,
    );
    expect(crossAccountPermissions.length).toBe(4); // 2 actions * 2 Function URLs
    expect(
      crossAccountPermissions.some(
        (p) =>
          p.Properties.Action === 'lambda:InvokeFunctionUrl' &&
          p.Properties.FunctionUrlAuthType === 'AWS_IAM',
      ),
    ).toBe(true);
    expect(crossAccountPermissions.some((p) => p.Properties.Action === 'lambda:InvokeFunction')).toBe(true);
    expect(permissions.some((p) => p.Properties.Principal === '*')).toBe(false);

    // When leaderboardCallerRoleArns is explicitly provided (Option A PR #27), ONLY LeaderboardRoleArn
    // may invoke LeaderboardFn; RevealWorkflowRole is excluded from LeaderboardFn and vice versa.
    const isoPermissions = Object.entries(isolatedLeaderboardRealtime.findResources('AWS::Lambda::Permission'));
    const lbPermsForLbRole = isoPermissions.filter(
      ([id, p]) => id.includes('LeaderboardFn') && p.Properties.Principal === TEST_LEADERBOARD_ROLE_ARN,
    );
    const lbPermsForRevealRole = isoPermissions.filter(
      ([id, p]) => id.includes('LeaderboardFn') && p.Properties.Principal === TEST_REVEAL_ROLE_ARN,
    );
    const partyPermsForLbRole = isoPermissions.filter(
      ([id, p]) => id.includes('CreatePartyFn') && p.Properties.Principal === TEST_LEADERBOARD_ROLE_ARN,
    );
    expect(lbPermsForLbRole).toHaveLength(2);
    expect(lbPermsForRevealRole).toHaveLength(0);
    expect(partyPermsForLbRole).toHaveLength(0);

    // Without callerRoleArns/leaderboardCallerRoleArns, zero cross-account Function URL permissions exist.
    const unboundedPerms = Object.entries(unboundedSandboxRealtime.findResources('AWS::Lambda::Permission')).filter(
      ([id]) => id.includes('PartyHttpApi'),
    );
    expect(unboundedPerms).toHaveLength(0);
  });

  it('excludes query strings and tokens from WebSocket access logs', () => {
    const stages = sandboxRealtime.findResources('AWS::ApiGatewayV2::Stage');
    const stageValues = Object.values(stages);
    expect(stageValues).toHaveLength(1);
    const format = String(stageValues[0].Properties?.AccessLogSettings?.Format ?? '');
    expect(format).toContain('$context.connectionId');
    expect(format.toLowerCase()).not.toContain('querystring');
    expect(format.toLowerCase()).not.toContain('requestpath');
    expect(format.toLowerCase()).not.toContain('token');
    expect(format.toLowerCase()).not.toContain('header');
  });

  it('enforces least-privilege IAM, Node.js 22 ARM64, tags, and zero GameLift/EC2 resources', () => {
    sandboxRealtime.resourceCountIs('AWS::Lambda::Function', 10);
    const lambdas = sandboxRealtime.findResources('AWS::Lambda::Function');
    for (const fn of Object.values(lambdas)) {
      expect(fn.Properties.Runtime).toBe('nodejs22.x');
      expect(fn.Properties.Architectures).toEqual(['arm64']);
      expect(fn.Properties.MemorySize).toBe(256);
      expect(fn.Properties.Tags).toEqual(
        expect.arrayContaining([
          { Key: 'owner', Value: 'prasanna' },
          { Key: 'project', Value: 'secret-santa' },
          { Key: 'stage', Value: 'sandbox' },
        ]),
      );
    }

    const policies = Object.entries(sandboxRealtime.findResources('AWS::IAM::Policy'));
    const actionsFor = (needle: string): string[] => {
      const policy = policies.find(([logicalId]) => logicalId.includes(needle))?.[1];
      expect(policy).toBeDefined();
      return (policy!.Properties.PolicyDocument.Statement as Array<{ Action: string | string[] }>)
        .flatMap((s) => (Array.isArray(s.Action) ? s.Action : [s.Action]))
        .sort();
    };

    expect(actionsFor('AuthorizerFn')).toEqual(['dynamodb:GetItem', 'dynamodb:Query']);
    expect(actionsFor('EchoFn')).toEqual([
      'dynamodb:DeleteItem',
      'dynamodb:GetItem',
      'dynamodb:UpdateItem',
      'execute-api:ManageConnections',
    ]);
    expect(actionsFor('SyncFn')).toEqual([
      'dynamodb:DeleteItem',
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
      'execute-api:ManageConnections',
    ]);
    expect(actionsFor('CreatePartyFn')).toEqual([
      'dynamodb:ConditionCheckItem',
      'dynamodb:GetItem',
      'dynamodb:PutItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
    ]);
    expect(actionsFor('LeaderboardFn')).toEqual(['dynamodb:Query']);

    // Zero GameLift or EC2 resources across sandbox and demo stacks.
    for (const tpl of [sandboxData, sandboxRealtime, demoData, demoRealtime]) {
    const types = Object.values(tpl.toJSON().Resources ?? {}).map((r: unknown) => (r as { Type: string }).Type);
      expect(types.some((t) => t.startsWith('AWS::GameLift::'))).toBe(false);
      expect(types.some((t) => t.startsWith('AWS::EC2::'))).toBe(false);
    }
  });

  it('synthesizes 10 Week-3 CloudWatch alarms and 2 structured log metric filters without exceeding Always Free tier', () => {
    sandboxRealtime.resourceCountIs('AWS::CloudWatch::Alarm', 10);
    sandboxRealtime.resourceCountIs('AWS::Logs::MetricFilter', 2);

    const alarms = Object.values(sandboxRealtime.findResources('AWS::CloudWatch::Alarm'));
    for (const alarm of alarms) {
      expect(alarm.Properties.AlarmName).toMatch(/^SecretSanta-sandbox-Party-/);
      expect(alarm.Properties.TreatMissingData).toBe('notBreaching');
      expect(alarm.Properties.ComparisonOperator).toBe('GreaterThanOrEqualToThreshold');
    }

    sandboxRealtime.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'SecretSanta-sandbox-Party-WebSocketIntegrationErrors',
      Namespace: 'AWS/ApiGateway',
      MetricName: 'IntegrationError',
      Threshold: 1,
    });
    sandboxRealtime.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'SecretSanta-sandbox-Party-WebSocketExecutionErrors',
      Namespace: 'AWS/ApiGateway',
      MetricName: 'ExecutionError',
      Threshold: 1,
    });
    sandboxRealtime.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'SecretSanta-sandbox-Party-FinalizeDurationHigh',
      Namespace: 'AWS/Lambda',
      MetricName: 'Duration',
      Threshold: 10000,
      EvaluationPeriods: 2,
    });
    sandboxRealtime.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'SecretSanta-sandbox-Party-FailedRoundFinalization',
      Namespace: 'SecretSanta/Party',
      MetricName: 'FailedRoundFinalization',
      Threshold: 1,
    });
    sandboxRealtime.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'SecretSanta-sandbox-Party-ResultsBroadcastIncomplete',
      Namespace: 'SecretSanta/Party',
      MetricName: 'ResultsBroadcastIncomplete',
      Threshold: 1,
    });

    const alarmText = JSON.stringify(alarms);
    expect(alarmText).toContain('AWS/DynamoDB');
    expect(alarmText).toContain('ThrottledRequests');
    expect(alarmText).toContain('AWS/States');
    expect(alarmText).toContain('ExecutionsFailed');

    sandboxRealtime.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '{ $.event = "party_finalize_failed_recorded" }',
      MetricTransformations: [
        {
          DefaultValue: 0,
          MetricName: 'FailedRoundFinalization',
          MetricNamespace: 'SecretSanta/Party',
          MetricValue: '1',
        },
      ],
    });
    sandboxRealtime.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: '{ $.event = "ws_results_broadcast_incomplete" }',
      MetricTransformations: [
        {
          DefaultValue: 0,
          MetricName: 'ResultsBroadcastIncomplete',
          MetricNamespace: 'SecretSanta/Party',
          MetricValue: '1',
        },
      ],
    });

    // Demo stage uses SecretSanta-demo-Party- alarm names too.
    demoRealtime.resourceCountIs('AWS::CloudWatch::Alarm', 10);
    const demoAlarms = Object.values(demoRealtime.findResources('AWS::CloudWatch::Alarm'));
    for (const alarm of demoAlarms) {
      expect(alarm.Properties.AlarmName).toMatch(/^SecretSanta-demo-Party-/);
    }
  });

  it('applies 7-day destroyable logs in sandbox and 30-day retained logs + tags in demo', () => {
    // 10 Lambdas + 1 WebSocket access log group + 1 Step Functions log group = 12 LogGroups.
    const sandboxLogs = Object.values(sandboxRealtime.findResources('AWS::Logs::LogGroup'));
    expect(sandboxLogs).toHaveLength(12);
    for (const lg of sandboxLogs) {
      expect(lg.DeletionPolicy).toBe('Delete');
      expect(lg.Properties.RetentionInDays).toBe(7);
    }

    const demoLogs = Object.values(demoRealtime.findResources('AWS::Logs::LogGroup'));
    expect(demoLogs).toHaveLength(12);
    for (const lg of demoLogs) {
      expect(lg.DeletionPolicy).toBe('Retain');
      expect(lg.Properties.RetentionInDays).toBe(30);
    }

    demoRealtime.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: 'prod',
      Tags: {
        owner: 'prasanna',
        project: 'secret-santa',
        stage: 'demo',
      },
    });
  });

  it('enforces fail-closed synthesis and applies configured permissionsBoundaryArn to all 11 service roles in both sandbox and demo', () => {
    // Regression check: missing permissionsBoundaryArn rejects synthesis for sandbox & demo.
    expect(() => synthStage('sandbox')).toThrow(/Missing IAM permissions boundary ARN/);
    expect(() => synthStage('demo')).toThrow(/Missing IAM permissions boundary ARN for stage "demo"/);
    expect(() => synthStage('demo', { allowUnboundedSandbox: 'true' })).toThrow(
      /Unbounded IAM mode.*prohibited for stage "demo"/,
    );

    for (const [dataTpl, realtimeTpl] of [
      [sandboxData, sandboxRealtime],
      [demoData, demoRealtime],
    ]) {
      const roles = realtimeTpl.findResources('AWS::IAM::Role');
      const roleEntries = Object.entries(roles);
      expect(roleEntries).toHaveLength(11); // 10 Lambda execution roles + 1 Step Functions role

      for (const [logicalId, role] of roleEntries) {
        expect(logicalId).not.toContain('cdk-hnb659fds');
        expect(role.Properties.PermissionsBoundary).toBe(TEST_BOUNDARY_ARN);
        expect(JSON.stringify(role.Properties)).not.toContain('AdministratorAccess');
      }

      // Data stack introduces zero IAM roles; neither stack creates an inline ManagedPolicy resource.
      expect(Object.keys(dataTpl.findResources('AWS::IAM::Role'))).toHaveLength(0);
      expect(Object.keys(dataTpl.findResources('AWS::IAM::ManagedPolicy'))).toHaveLength(0);
      expect(Object.keys(realtimeTpl.findResources('AWS::IAM::ManagedPolicy'))).toHaveLength(0);

      realtimeTpl.hasOutput('RuntimePermissionsBoundaryArn', { Value: TEST_BOUNDARY_ARN });
      for (const url of Object.values(realtimeTpl.findResources('AWS::Lambda::Url'))) {
        expect(url.Properties.AuthType).toBe('AWS_IAM');
      }
    }

    // Explicit opt-in unbounded sandbox synthesizes without inventing a boundary ARN.
    const unboundedRoles = Object.values(unboundedSandboxRealtime.findResources('AWS::IAM::Role'));
    expect(unboundedRoles).toHaveLength(11);
    for (const role of unboundedRoles) {
      expect(role.Properties.PermissionsBoundary).toBeUndefined();
    }
    unboundedSandboxRealtime.hasOutput('RuntimePermissionsBoundaryArn', { Value: 'none (not configured)' });
  });

  it('keeps all Lambda inline policies free of Resource:"*" and admin actions, and aligns with runtime-permissions-boundary.json', () => {
    const boundaryDoc = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, '..', 'deployment', 'security', 'runtime-permissions-boundary.json'),
        'utf8',
      ),
    ) as {
      Statement: Array<{ Effect: string; Action: string | string[]; Resource: string | string[] }>;
    };

    const allowedBoundaryActions = new Set(
      boundaryDoc.Statement.filter((s) => s.Effect === 'Allow').flatMap((s) =>
        Array.isArray(s.Action) ? s.Action : [s.Action],
      ),
    );
    const deniedBoundaryActions = new Set(
      boundaryDoc.Statement.filter((s) => s.Effect === 'Deny').flatMap((s) =>
        Array.isArray(s.Action) ? s.Action : [s.Action],
      ),
    );
    expect([...deniedBoundaryActions]).toEqual(
      expect.arrayContaining(['iam:*', 'sts:*', 'cloudformation:*', 's3:*', 'ec2:*', 'aws-portal:*', 'billing:*']),
    );

    const policies = Object.entries(sandboxRealtime.findResources('AWS::IAM::Policy'));
    expect(policies).toHaveLength(11);

    for (const [logicalId, policy] of policies) {
      const statements = policy.Properties.PolicyDocument.Statement as Array<{
        Action: string | string[];
        Resource: unknown;
      }>;
      for (const stmt of statements) {
        const actions = Array.isArray(stmt.Action) ? stmt.Action : [stmt.Action];
        for (const action of actions) {
          expect(action).not.toBe('*');
          expect(action).not.toMatch(/^(iam|sts|s3|cloudformation):/i);
          expect(allowedBoundaryActions.has(action)).toBe(true);
        }

        if (!logicalId.includes('RoundTimerStateMachineRole')) {
          // Every Lambda inline policy statement must avoid Resource:"*".
          const resources = Array.isArray(stmt.Resource) ? stmt.Resource : [stmt.Resource];
          expect(resources).not.toContain('*');
        } else if (actions.includes('lambda:InvokeFunction')) {
          const resources = Array.isArray(stmt.Resource) ? stmt.Resource : [stmt.Resource];
          expect(resources).not.toContain('*');
        }
      }
    }
  });
});
