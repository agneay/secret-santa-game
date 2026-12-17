import * as path from 'path';
import { Duration } from 'aws-cdk-lib';
import { AccessLogFormat } from 'aws-cdk-lib/aws-apigateway';
import {
  LogGroupLogDestination,
  WebSocketApi,
  WebSocketStage,
} from 'aws-cdk-lib/aws-apigatewayv2';
import { WebSocketLambdaAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { WebSocketLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { PartyStageConfig } from '../config';

export interface PartyWebSocketApiProps {
  config: PartyStageConfig;
  partyStateTable: ITable;
}

const LAMBDA_ROOT = path.join(__dirname, '..', '..', 'lambda');

export class PartyWebSocketApi extends Construct {
  readonly api: WebSocketApi;
  readonly stage: WebSocketStage;
  readonly authorizerFn: NodejsFunction;
  readonly connectFn: NodejsFunction;
  readonly disconnectFn: NodejsFunction;
  readonly echoFn: NodejsFunction;
  readonly syncFn: NodejsFunction;
  readonly startFn: NodejsFunction;
  readonly tapFn: NodejsFunction;

  constructor(scope: Construct, id: string, props: PartyWebSocketApiProps) {
    super(scope, id);
    const { config, partyStateTable } = props;

    const makeLambda = (fnId: string, entryRelativePath: string): NodejsFunction =>
      new NodejsFunction(this, fnId, {
        entry: path.join(LAMBDA_ROOT, entryRelativePath),
        runtime: Runtime.NODEJS_22_X,
        architecture: Architecture.ARM_64,
        memorySize: 256,
        timeout: Duration.seconds(10),
        environment: {
          PARTY_STATE_TABLE: partyStateTable.tableName,
        },
        logGroup: new LogGroup(this, `${fnId}Logs`, {
          retention: config.logRetention,
          removalPolicy: config.removalPolicy,
        }),
        bundling: { minify: true, sourceMap: true, target: 'node22' },
      });

    this.authorizerFn = makeLambda('AuthorizerFn', path.join('authorizer', 'connect.ts'));
    this.connectFn = makeLambda('ConnectFn', path.join('websocket', 'connect.ts'));
    this.disconnectFn = makeLambda('DisconnectFn', path.join('websocket', 'disconnect.ts'));
    this.echoFn = makeLambda('EchoFn', path.join('websocket', 'echo.ts'));
    this.syncFn = makeLambda('SyncFn', path.join('websocket', 'sync.ts'));
    this.startFn = makeLambda('StartFn', path.join('websocket', 'start.ts'));
    this.tapFn = makeLambda('TapFn', path.join('websocket', 'tap.ts'));

    // Least-privilege DynamoDB permissions per handler (no Scan, BatchWrite, or Stream actions).
    partyStateTable.grant(this.authorizerFn, 'dynamodb:GetItem', 'dynamodb:Query');
    partyStateTable.grant(
      this.connectFn,
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:PutItem',
      'dynamodb:UpdateItem',
      'dynamodb:DeleteItem',
      'dynamodb:ConditionCheckItem',
    );
    partyStateTable.grant(
      this.disconnectFn,
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:DeleteItem',
      'dynamodb:UpdateItem',
    );
    partyStateTable.grant(this.echoFn, 'dynamodb:GetItem', 'dynamodb:DeleteItem', 'dynamodb:UpdateItem');
    partyStateTable.grant(
      this.syncFn,
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:DeleteItem',
      'dynamodb:UpdateItem',
    );
    partyStateTable.grant(
      this.startFn,
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
      'dynamodb:DeleteItem',
    );
    partyStateTable.grant(
      this.tapFn,
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
      'dynamodb:DeleteItem',
    );

    const authorizer = new WebSocketLambdaAuthorizer('ConnectAuthorizer', this.authorizerFn, {
      identitySource: ['route.request.querystring.party', 'route.request.querystring.token'],
    });

    this.api = new WebSocketApi(this, 'Api', {
      apiName: `${config.stackPrefix}-WebSocket`,
      description: 'Secret Santa serverless live party WebSocket API',
      routeSelectionExpression: '$request.body.action',
      connectRouteOptions: {
        integration: new WebSocketLambdaIntegration('ConnectIntegration', this.connectFn),
        authorizer,
      },
      disconnectRouteOptions: {
        integration: new WebSocketLambdaIntegration('DisconnectIntegration', this.disconnectFn),
      },
    });

    this.api.addRoute('echo', {
      integration: new WebSocketLambdaIntegration('EchoIntegration', this.echoFn),
    });
    this.api.addRoute('sync', {
      integration: new WebSocketLambdaIntegration('SyncIntegration', this.syncFn),
    });
    this.api.addRoute('start', {
      integration: new WebSocketLambdaIntegration('StartIntegration', this.startFn),
    });
    this.api.addRoute('tap', {
      integration: new WebSocketLambdaIntegration('TapIntegration', this.tapFn),
    });

    const accessLogGroup = new LogGroup(this, 'AccessLogs', {
      retention: config.logRetention,
      removalPolicy: config.removalPolicy,
    });

    // Security rule: never log query strings or authorization tokens in API Gateway access logs.
    this.stage = new WebSocketStage(this, 'ProdStage', {
      webSocketApi: this.api,
      stageName: 'prod',
      autoDeploy: true,
      throttle: {
        rateLimit: 100,
        burstLimit: 200,
      },
      accessLogSettings: {
        destination: new LogGroupLogDestination(accessLogGroup),
        format: AccessLogFormat.custom(
          JSON.stringify({
            requestId: '$context.requestId',
            connectionId: '$context.connectionId',
            routeKey: '$context.routeKey',
            eventType: '$context.eventType',
            status: '$context.status',
            integrationStatus: '$context.integrationStatus',
            requestTimeEpoch: '$context.requestTimeEpoch',
          }),
        ),
      },
    });

    this.stage.grantManagementApiAccess(this.connectFn);
    this.stage.grantManagementApiAccess(this.disconnectFn);
    this.stage.grantManagementApiAccess(this.echoFn);
    this.stage.grantManagementApiAccess(this.syncFn);
    this.stage.grantManagementApiAccess(this.startFn);
    this.stage.grantManagementApiAccess(this.tapFn);
  }
}
