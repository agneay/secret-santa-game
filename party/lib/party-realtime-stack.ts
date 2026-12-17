import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';
import { PartyStageConfig } from './config';
import { PartyWebSocketApi } from './constructs/websocket-api';

export interface PartyRealtimeStackProps extends StackProps {
  config: PartyStageConfig;
  partyStateTable: ITable;
}

export class PartyRealtimeStack extends Stack {
  readonly webSocketApi: PartyWebSocketApi;

  constructor(scope: Construct, id: string, props: PartyRealtimeStackProps) {
    super(scope, id, props);

    this.webSocketApi = new PartyWebSocketApi(this, 'PartyWebSocket', {
      config: props.config,
      partyStateTable: props.partyStateTable,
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
  }
}
