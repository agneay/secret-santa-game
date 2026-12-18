import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';
import { PartyStageConfig } from './config';
import { PartyHttpApi } from './constructs/party-api';
import { PartyMonitoring } from './constructs/party-monitoring';
import { PartyRoundTimer } from './constructs/round-timer';
import { PartyWebSocketApi } from './constructs/websocket-api';
import { applyRuntimePermissionsBoundary } from './permissions-boundary';

export interface PartyRealtimeStackProps extends StackProps {
  config: PartyStageConfig;
  partyStateTable: ITable;
  leaderboardTable: ITable;
}

export class PartyRealtimeStack extends Stack {
  readonly webSocketApi: PartyWebSocketApi;
  readonly roundTimer: PartyRoundTimer;
  readonly httpApi: PartyHttpApi;
  readonly monitoring: PartyMonitoring;

  constructor(scope: Construct, id: string, props: PartyRealtimeStackProps) {
    super(scope, id, props);
    const { config, partyStateTable, leaderboardTable } = props;

    applyRuntimePermissionsBoundary(this, config.permissionsBoundaryArn);

    this.webSocketApi = new PartyWebSocketApi(this, 'PartyWebSocket', {
      config,
      partyStateTable,
    });

    this.roundTimer = new PartyRoundTimer(this, 'RoundTimer', {
      config,
      partyStateTable,
      leaderboardTable,
      stage: this.webSocketApi.stage,
    });

    this.roundTimer.stateMachine.grantStartExecution(this.webSocketApi.startFn);
    this.webSocketApi.startFn.addEnvironment(
      'ROUND_TIMER_STATE_MACHINE_ARN',
      this.roundTimer.stateMachine.stateMachineArn,
    );

    this.httpApi = new PartyHttpApi(this, 'PartyHttpApi', {
      config,
      partyStateTable,
      leaderboardTable,
      wsEndpoint: this.webSocketApi.stage.url,
    });

    this.monitoring = new PartyMonitoring(this, 'PartyMonitoring', {
      config,
      lambdaFunctions: [
        this.webSocketApi.authorizerFn,
        this.webSocketApi.connectFn,
        this.webSocketApi.disconnectFn,
        this.webSocketApi.echoFn,
        this.webSocketApi.syncFn,
        this.webSocketApi.startFn,
        this.webSocketApi.tapFn,
        this.roundTimer.finalizeFn,
        this.httpApi.createPartyFn,
        this.httpApi.leaderboardFn,
      ],
      finalizeFn: this.roundTimer.finalizeFn,
      tapFn: this.webSocketApi.tapFn,
      createPartyFn: this.httpApi.createPartyFn,
      startFn: this.webSocketApi.startFn,
      webSocketApiId: this.webSocketApi.api.apiId,
      webSocketStageName: this.webSocketApi.stage.stageName,
      partyStateTable,
      leaderboardTable,
      roundTimerStateMachine: this.roundTimer.stateMachine,
      finalizeLogGroup: this.roundTimer.finalizeLogGroup,
    });

    new CfnOutput(this, 'WebSocketUrl', {
      value: this.webSocketApi.stage.url,
      description: 'WebSocket endpoint URL (wss://<api-id>.execute-api.<region>.amazonaws.com/prod)',
    });
    new CfnOutput(this, 'WebSocketCallbackUrl', {
      value: this.webSocketApi.stage.callbackUrl,
      description: 'API Gateway Management API callback URL for @connections',
    });
    new CfnOutput(this, 'WebSocketApiId', {
      value: this.webSocketApi.api.apiId,
      description: 'API Gateway WebSocket API identifier',
    });
    new CfnOutput(this, 'CreatePartyUrl', {
      value: this.httpApi.createPartyUrl.url,
      description: 'AWS_IAM Function URL for POST /party (Account A reveal workflow)',
    });
    new CfnOutput(this, 'LeaderboardUrl', {
      value: this.httpApi.leaderboardUrl.url,
      description: 'AWS_IAM Function URL for GET /leaderboard?groupId=...',
    });
    new CfnOutput(this, 'RoundTimerStateMachineArn', {
      value: this.roundTimer.stateMachine.stateMachineArn,
      description: 'Step Functions Standard state machine ARN for the 60-second round timer',
    });
    new CfnOutput(this, 'PartyAccountId', {
      value: this.account,
      description: 'AWS Account C ID',
    });
    new CfnOutput(this, 'AllowedPartyCallers', {
      value: this.httpApi.allowedPartyCallers,
      description: 'Cross-account principals allowed to call POST /party',
    });
    new CfnOutput(this, 'AllowedLeaderboardCallers', {
      value: this.httpApi.allowedLeaderboardCallers,
      description: 'Cross-account principals allowed to call GET /leaderboard',
    });
    new CfnOutput(this, 'RuntimePermissionsBoundaryArn', {
      value: config.permissionsBoundaryArn ?? 'none (not configured)',
      description: 'Customer-managed IAM permissions boundary applied to Account C service roles',
    });
    new CfnOutput(this, 'PartyMode', {
      value: config.mock ? 'mock' : 'live',
      description: 'Whether Party API uses mock responses or DynamoDB',
    });
  }
}
