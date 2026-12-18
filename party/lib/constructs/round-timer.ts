import * as path from 'path';
import { Duration } from 'aws-cdk-lib';
import { WebSocketStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup } from 'aws-cdk-lib/aws-logs';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { Construct } from 'constructs';
import { PartyStageConfig } from '../config';

export interface PartyRoundTimerProps {
  config: PartyStageConfig;
  partyStateTable: ITable;
  leaderboardTable: ITable;
  stage: WebSocketStage;
}

const LAMBDA_ROOT = path.join(__dirname, '..', '..', 'lambda');

export class PartyRoundTimer extends Construct {
  readonly finalizeFn: NodejsFunction;
  readonly finalizeLogGroup: LogGroup;
  readonly stateMachine: sfn.StateMachine;

  constructor(scope: Construct, id: string, props: PartyRoundTimerProps) {
    super(scope, id);
    const { config, partyStateTable, leaderboardTable, stage } = props;

    this.finalizeLogGroup = new LogGroup(this, 'FinalizeFnLogs', {
      retention: config.logRetention,
      removalPolicy: config.removalPolicy,
    });

    this.finalizeFn = new NodejsFunction(this, 'FinalizeFn', {
      entry: path.join(LAMBDA_ROOT, 'game', 'finalize.ts'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(15),
      environment: {
        PARTY_STATE_TABLE: partyStateTable.tableName,
        LEADERBOARD_TABLE: leaderboardTable.tableName,
        WEBSOCKET_CALLBACK_URL: stage.callbackUrl,
      },
      logGroup: this.finalizeLogGroup,
      bundling: { minify: true, sourceMap: true, target: 'node22' },
    });

    partyStateTable.grant(
      this.finalizeFn,
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:UpdateItem',
      'dynamodb:DeleteItem',
    );
    leaderboardTable.grant(this.finalizeFn, 'dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:UpdateItem');
    stage.grantManagementApiAccess(this.finalizeFn);

    const waitUntilEndsAt = new sfn.Wait(this, 'WaitUntilEndsAt', {
      time: sfn.WaitTime.timestampPath('$.endsAt'),
    });

    const finalizeTask = new tasks.LambdaInvoke(this, 'FinalizeRound', {
      lambdaFunction: this.finalizeFn,
      payloadResponseOnly: true,
    });
    finalizeTask.addRetry({
      maxAttempts: 3,
      interval: Duration.seconds(2),
      backoffRate: 2,
    });

    const recordFinalizeFailure = new tasks.LambdaInvoke(this, 'RecordFinalizeFailure', {
      lambdaFunction: this.finalizeFn,
      payload: sfn.TaskInput.fromObject({
        action: 'recordFailure',
        gameSessionId: sfn.JsonPath.stringAt('$.gameSessionId'),
        partyId: sfn.JsonPath.stringAt('$.partyId'),
        groupId: sfn.JsonPath.stringAt('$.groupId'),
        round: sfn.JsonPath.numberAt('$.round'),
        endsAt: sfn.JsonPath.stringAt('$.endsAt'),
        errorInfo: sfn.JsonPath.objectAt('$.error'),
      }),
      payloadResponseOnly: true,
    });
    recordFinalizeFailure.addRetry({
      maxAttempts: 2,
      interval: Duration.seconds(1),
      backoffRate: 2,
    });

    const failedTerminalState = new sfn.Fail(this, 'FinalizationFailed', {
      error: 'FinalizationExhausted',
      cause: 'Round finalization failed after retries; failure metadata recorded for safe recovery',
    });

    finalizeTask.addCatch(recordFinalizeFailure.next(failedTerminalState), {
      errors: ['States.ALL'],
      resultPath: '$.error',
    });

    const sfnLogGroup = new LogGroup(this, 'TimerLogs', {
      retention: config.logRetention,
      removalPolicy: config.removalPolicy,
    });

    this.stateMachine = new sfn.StateMachine(this, 'StateMachine', {
      stateMachineName: `${config.stackPrefix}-RoundTimer`,
      stateMachineType: sfn.StateMachineType.STANDARD,
      definitionBody: sfn.DefinitionBody.fromChainable(waitUntilEndsAt.next(finalizeTask)),
      timeout: Duration.minutes(15),
      logs: {
        destination: sfnLogGroup,
        level: sfn.LogLevel.ERROR,
        includeExecutionData: false,
      },
    });
  }
}
