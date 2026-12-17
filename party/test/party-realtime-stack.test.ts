import { App, Tags } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { readStageConfig, type Stage } from '../lib/config';
import { PartyDataStack } from '../lib/party-data-stack';
import { PartyRealtimeStack } from '../lib/party-realtime-stack';

function synthStage(stage: Stage) {
  const app = new App({ context: { stage, region: 'ap-south-1' } });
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

beforeAll(() => {
  ({ dataTemplate: sandboxData, realtimeTemplate: sandboxRealtime } = synthStage('sandbox'));
  ({ dataTemplate: demoData, realtimeTemplate: demoRealtime } = synthStage('demo'));
}, 30_000);

describe('PartyRealtimeStack CDK synthesis', () => {
  it('creates WebSocket API, routes ($connect, $disconnect, echo), REQUEST authorizer, and prod stage', () => {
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

    sandboxRealtime.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: 'prod',
      AutoDeploy: true,
      Tags: {
        owner: 'prasanna',
        project: 'secret-santa',
        stage: 'sandbox',
      },
    });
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

  it('enforces least-privilege IAM, Node.js 22 ARM64, tags, and zero GameLift/EC2/FunctionURL resources', () => {
    sandboxRealtime.resourceCountIs('AWS::Lambda::Function', 4);
    const lambdas = sandboxRealtime.findResources('AWS::Lambda::Function');
    for (const fn of Object.values(lambdas)) {
      expect(fn.Properties.Runtime).toBe('nodejs22.x');
      expect(fn.Properties.Architectures).toEqual(['arm64']);
      expect(fn.Properties.MemorySize).toBe(256);
      expect(fn.Properties.Timeout).toBe(10);
      expect(fn.Properties.Tags).toEqual(
        expect.arrayContaining([
          { Key: 'owner', Value: 'prasanna' },
          { Key: 'project', Value: 'secret-santa' },
          { Key: 'stage', Value: 'sandbox' },
        ]),
      );
    }

    const policies = Object.entries(sandboxRealtime.findResources('AWS::IAM::Policy'));

    // Authorizer must receive ONLY dynamodb:GetItem and dynamodb:Query (no Scan, BatchGet, writes, or streams).
    const authPolicy = policies.find(([logicalId]) => logicalId.includes('AuthorizerFn'))?.[1];
    expect(authPolicy).toBeDefined();
    const authActions = (authPolicy!.Properties.PolicyDocument.Statement as Array<{ Action: string | string[] }>).flatMap(
      (s) => (Array.isArray(s.Action) ? s.Action : [s.Action]),
    );
    expect(authActions.sort()).toEqual(['dynamodb:GetItem', 'dynamodb:Query']);

    // Echo must receive ONLY GetItem, DeleteItem, UpdateItem + stage-scoped execute-api:ManageConnections.
    const echoPolicy = policies.find(([logicalId]) => logicalId.includes('EchoFn'))?.[1];
    expect(echoPolicy).toBeDefined();
    const echoActions = (echoPolicy!.Properties.PolicyDocument.Statement as Array<{ Action: string | string[] }>).flatMap(
      (s) => (Array.isArray(s.Action) ? s.Action : [s.Action]),
    );
    expect(echoActions.sort()).toEqual([
      'dynamodb:DeleteItem',
      'dynamodb:GetItem',
      'dynamodb:UpdateItem',
      'execute-api:ManageConnections',
    ]);
    expect(JSON.stringify(echoPolicy)).toContain('/prod/*/@connections/*');

    // Zero GameLift, EC2, or Lambda Function URL resources across sandbox and demo stacks.
    for (const tpl of [sandboxData, sandboxRealtime, demoData, demoRealtime]) {
      const types = Object.values(tpl.toJSON().Resources ?? {}).map((r: unknown) => (r as { Type: string }).Type);
      expect(types.some((t) => t.startsWith('AWS::GameLift::'))).toBe(false);
      expect(types.some((t) => t.startsWith('AWS::EC2::'))).toBe(false);
      expect(types.includes('AWS::Lambda::Url')).toBe(false);
    }
  });

  it('applies 7-day destroyable logs in sandbox and 30-day retained logs + tags in demo', () => {
    const sandboxLogs = Object.values(sandboxRealtime.findResources('AWS::Logs::LogGroup'));
    expect(sandboxLogs).toHaveLength(5);
    for (const lg of sandboxLogs) {
      expect(lg.DeletionPolicy).toBe('Delete');
      expect(lg.Properties.RetentionInDays).toBe(7);
    }

    const demoLogs = Object.values(demoRealtime.findResources('AWS::Logs::LogGroup'));
    expect(demoLogs).toHaveLength(5);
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
});
