import { App, Tags } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { beforeAll, describe, expect, it } from 'vitest';
import { readStageConfig } from '../lib/config';
import { PartyDataStack } from '../lib/party-data-stack';
import { PartyRealtimeStack } from '../lib/party-realtime-stack';

let dataTemplate: Template;
let realtimeTemplate: Template;

beforeAll(() => {
  const app = new App({ context: { stage: 'sandbox', region: 'ap-south-1' } });
  const config = readStageConfig(app);
  const env = { region: config.region };
  const data = new PartyDataStack(app, `${config.stackPrefix}-Data`, { env, config });
  const realtime = new PartyRealtimeStack(app, `${config.stackPrefix}-Realtime`, {
    env,
    config,
    partyStateTable: data.partyStateTable,
  });
  Tags.of(app).add('project', 'secret-santa');
  Tags.of(app).add('owner', 'prasanna');
  Tags.of(app).add('stage', config.stage);
  dataTemplate = Template.fromStack(data);
  realtimeTemplate = Template.fromStack(realtime);
}, 30_000);

describe('PartyRealtimeStack CDK synthesis', () => {
  it('creates WebSocket API, routes ($connect, $disconnect, echo), REQUEST authorizer, and prod stage', () => {

    realtimeTemplate.hasResourceProperties('AWS::ApiGatewayV2::Api', {
      Name: 'SecretSanta-sandbox-Party-WebSocket',
      ProtocolType: 'WEBSOCKET',
      RouteSelectionExpression: '$request.body.action',
    });

    realtimeTemplate.hasResourceProperties('AWS::ApiGatewayV2::Authorizer', {
      AuthorizerType: 'REQUEST',
      IdentitySource: ['route.request.querystring.party', 'route.request.querystring.token'],
    });

    realtimeTemplate.hasResourceProperties('AWS::ApiGatewayV2::Route', {
      RouteKey: '$connect',
      AuthorizationType: 'CUSTOM',
      AuthorizerId: Match.anyValue(),
    });
    realtimeTemplate.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: '$disconnect' });
    realtimeTemplate.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'echo' });

    realtimeTemplate.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
      StageName: 'prod',
      AutoDeploy: true,
    });
  });

  it('excludes query strings and tokens from WebSocket access logs', () => {
    const stages = realtimeTemplate.findResources('AWS::ApiGatewayV2::Stage');
    const stageValues = Object.values(stages);
    expect(stageValues).toHaveLength(1);
    const format = String(stageValues[0].Properties?.AccessLogSettings?.Format ?? '');
    expect(format).toContain('$context.connectionId');
    expect(format.toLowerCase()).not.toContain('querystring');
    expect(format.toLowerCase()).not.toContain('requestpath');
    expect(format.toLowerCase()).not.toContain('token');
    expect(format.toLowerCase()).not.toContain('header');
  });

  it('uses Node.js 22 ARM64 Lambdas, least-privilege IAM, and zero GameLift/EC2 resources', () => {
    realtimeTemplate.resourceCountIs('AWS::Lambda::Function', 4);
    const lambdas = realtimeTemplate.findResources('AWS::Lambda::Function');
    for (const fn of Object.values(lambdas)) {
      expect(fn.Properties.Runtime).toBe('nodejs22.x');
      expect(fn.Properties.Architectures).toEqual(['arm64']);
      expect(fn.Properties.MemorySize).toBe(256);
      expect(fn.Properties.Timeout).toBe(10);
    }

    // Authorizer must have read-only DynamoDB permissions (no PutItem/DeleteItem/UpdateItem).
    const policies = Object.values(realtimeTemplate.findResources('AWS::IAM::Policy'));
    const authPolicy = policies.find((p) => JSON.stringify(p).includes('AuthorizerFn'));
    expect(authPolicy).toBeDefined();
    const authJson = JSON.stringify(authPolicy);
    expect(authJson).toContain('dynamodb:GetItem');
    expect(authJson).not.toContain('dynamodb:PutItem');
    expect(authJson).not.toContain('dynamodb:DeleteItem');
    expect(authJson).not.toContain('dynamodb:UpdateItem');

    // Echo handler has ManageConnections permission.
    expect(JSON.stringify(policies)).toContain('execute-api:ManageConnections');

    // Zero GameLift or EC2 fleet resources across both stacks.
    for (const tpl of [dataTemplate, realtimeTemplate]) {
      const json = tpl.toJSON();
      const types = Object.values(json.Resources ?? {}).map((r: unknown) => (r as { Type: string }).Type);
      expect(types.some((t) => t.startsWith('AWS::GameLift::'))).toBe(false);
      expect(types.some((t) => t.startsWith('AWS::EC2::'))).toBe(false);
    }
  });
});
