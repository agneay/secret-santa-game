import { Duration } from 'aws-cdk-lib';
import {
  Alarm,
  ComparisonOperator,
  MathExpression,
  Metric,
  TreatMissingData,
  type IMetric,
} from 'aws-cdk-lib/aws-cloudwatch';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { IFunction } from 'aws-cdk-lib/aws-lambda';
import { FilterPattern, ILogGroup, MetricFilter } from 'aws-cdk-lib/aws-logs';
import { StateMachine } from 'aws-cdk-lib/aws-stepfunctions';
import { Construct } from 'constructs';
import { PartyStageConfig } from '../config';

export interface PartyMonitoringProps {
  config: PartyStageConfig;
  lambdaFunctions: IFunction[];
  finalizeFn: IFunction;
  tapFn: IFunction;
  createPartyFn: IFunction;
  startFn: IFunction;
  webSocketApiId: string;
  webSocketStageName: string;
  partyStateTable: ITable;
  leaderboardTable: ITable;
  roundTimerStateMachine: StateMachine;
  finalizeLogGroup: ILogGroup;
}

function sumExpression(metrics: IMetric[], period: Duration, label: string): MathExpression {
  const usingMetrics: Record<string, IMetric> = {};
  const terms: string[] = [];
  metrics.forEach((m, idx) => {
    const id = `m${idx}`;
    usingMetrics[id] = m;
    terms.push(id);
  });
  return new MathExpression({
    expression: terms.join(' + '),
    usingMetrics,
    period,
    label,
  });
}

/**
 * Defines 10 CloudWatch Alarms + 2 structured Log Metric Filters covering all
 * critical failure, latency, and throttling modes within AWS's 10-alarm Always Free tier.
 */
export class PartyMonitoring extends Construct {
  readonly alarms: Alarm[];

  constructor(scope: Construct, id: string, props: PartyMonitoringProps) {
    super(scope, id);
    const {
      config,
      lambdaFunctions,
      finalizeFn,
      tapFn,
      createPartyFn,
      startFn,
      webSocketApiId,
      webSocketStageName,
      partyStateTable,
      leaderboardTable,
      roundTimerStateMachine,
      finalizeLogGroup,
    } = props;

    const oneMinute = Duration.minutes(1);

    // 1. Aggregated Lambda errors across all 10 handlers.
    const lambdaErrorsAlarm = new Alarm(this, 'LambdaErrorsAlarm', {
      alarmName: `${config.stackPrefix}-LambdaErrors`,
      alarmDescription: 'Triggers when any Account C Party Lambda emits >= 1 unhandled error in 1 minute',
      metric: sumExpression(
        lambdaFunctions.map((fn) => fn.metricErrors({ period: oneMinute, statistic: 'Sum' })),
        oneMinute,
        'Total Party Lambda Errors',
      ),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 2. Aggregated Lambda throttles across all 10 handlers.
    const lambdaThrottlesAlarm = new Alarm(this, 'LambdaThrottlesAlarm', {
      alarmName: `${config.stackPrefix}-LambdaThrottles`,
      alarmDescription: 'Triggers when any Account C Party Lambda experiences >= 1 throttle in 1 minute',
      metric: sumExpression(
        lambdaFunctions.map((fn) => fn.metricThrottles({ period: oneMinute, statistic: 'Sum' })),
        oneMinute,
        'Total Party Lambda Throttles',
      ),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 3. Finalizer Lambda duration approaching 15s timeout (2 consecutive minutes avoids cold-start noise).
    const finalizeDurationAlarm = new Alarm(this, 'FinalizeDurationHighAlarm', {
      alarmName: `${config.stackPrefix}-FinalizeDurationHigh`,
      alarmDescription: 'FinalizeFn max duration >= 10,000 ms (15s timeout) for 2 consecutive 1-minute periods',
      metric: finalizeFn.metricDuration({ period: oneMinute, statistic: 'Maximum' }),
      threshold: 10_000,
      evaluationPeriods: 2,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 4. Hot-path Lambda duration approaching 10s timeout (tap, start, create-party).
    const hotPathDurationAlarm = new Alarm(this, 'HotPathDurationHighAlarm', {
      alarmName: `${config.stackPrefix}-HotPathDurationHigh`,
      alarmDescription: 'TapFn/StartFn/CreatePartyFn max duration >= 5,000 ms (10s timeout) for 2 consecutive minutes',
      metric: new MathExpression({
        expression: 'MAX([d0, d1, d2])',
        usingMetrics: {
          d0: tapFn.metricDuration({ period: oneMinute, statistic: 'Maximum' }),
          d1: startFn.metricDuration({ period: oneMinute, statistic: 'Maximum' }),
          d2: createPartyFn.metricDuration({ period: oneMinute, statistic: 'Maximum' }),
        },
        period: oneMinute,
        label: 'Max Hot-Path Lambda Duration (ms)',
      }),
      threshold: 5_000,
      evaluationPeriods: 2,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 5. API Gateway WebSocket integration errors.
    const wsIntegrationErrorAlarm = new Alarm(this, 'WebSocketIntegrationErrorsAlarm', {
      alarmName: `${config.stackPrefix}-WebSocketIntegrationErrors`,
      alarmDescription: 'API Gateway WebSocket IntegrationError >= 1 in 1 minute',
      metric: new Metric({
        namespace: 'AWS/ApiGateway',
        metricName: 'IntegrationError',
        dimensionsMap: { ApiId: webSocketApiId, Stage: webSocketStageName },
        period: oneMinute,
        statistic: 'Sum',
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 6. API Gateway WebSocket execution errors.
    const wsExecutionErrorAlarm = new Alarm(this, 'WebSocketExecutionErrorsAlarm', {
      alarmName: `${config.stackPrefix}-WebSocketExecutionErrors`,
      alarmDescription: 'API Gateway WebSocket ExecutionError >= 1 in 1 minute',
      metric: new Metric({
        namespace: 'AWS/ApiGateway',
        metricName: 'ExecutionError',
        dimensionsMap: { ApiId: webSocketApiId, Stage: webSocketStageName },
        period: oneMinute,
        statistic: 'Sum',
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 7. DynamoDB throttling across PartyState & Leaderboard tables.
    const dynamoThrottleAlarm = new Alarm(this, 'DynamoDbThrottlesAlarm', {
      alarmName: `${config.stackPrefix}-DynamoDbThrottles`,
      alarmDescription: 'DynamoDB Read/Write/Request throttles >= 1 on PartyState or Leaderboard',
      metric: sumExpression(
        [
          partyStateTable.metric('ThrottledRequests', { period: oneMinute, statistic: 'Sum' }),
          partyStateTable.metric('ReadThrottleEvents', { period: oneMinute, statistic: 'Sum' }),
          partyStateTable.metric('WriteThrottleEvents', { period: oneMinute, statistic: 'Sum' }),
          leaderboardTable.metric('ThrottledRequests', { period: oneMinute, statistic: 'Sum' }),
          leaderboardTable.metric('ReadThrottleEvents', { period: oneMinute, statistic: 'Sum' }),
          leaderboardTable.metric('WriteThrottleEvents', { period: oneMinute, statistic: 'Sum' }),
        ],
        oneMinute,
        'Total Party DynamoDB Throttles',
      ),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 8. Step Functions RoundTimer execution failures & timeouts.
    const stepFunctionsFailureAlarm = new Alarm(this, 'RoundTimerFailuresAlarm', {
      alarmName: `${config.stackPrefix}-RoundTimerFailures`,
      alarmDescription: 'Step Functions RoundTimer ExecutionsFailed or ExecutionsTimedOut >= 1',
      metric: sumExpression(
        [
          roundTimerStateMachine.metricFailed({ period: oneMinute, statistic: 'Sum' }),
          roundTimerStateMachine.metricTimedOut({ period: oneMinute, statistic: 'Sum' }),
        ],
        oneMinute,
        'RoundTimer Execution Failures + Timeouts',
      ),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 9. Structured log metric filter for exhausted/failed round finalizations.
    const failedFinalizeFilter = new MetricFilter(this, 'FailedRoundFinalizationFilter', {
      logGroup: finalizeLogGroup,
      metricNamespace: 'SecretSanta/Party',
      metricName: 'FailedRoundFinalization',
      filterPattern: FilterPattern.stringValue('$.event', '=', 'party_finalize_failed_recorded'),
      metricValue: '1',
      defaultValue: 0,
    });
    const failedFinalizeAlarm = new Alarm(this, 'FailedRoundFinalizationAlarm', {
      alarmName: `${config.stackPrefix}-FailedRoundFinalization`,
      alarmDescription: 'Triggered when RoundTimer exhausted retries and recorded FINALIZATION_RETRYABLE failure metadata',
      metric: failedFinalizeFilter.metric({ period: oneMinute, statistic: 'Sum' }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    // 10. Structured log metric filter for incomplete results broadcasts.
    const incompleteBroadcastFilter = new MetricFilter(this, 'ResultsBroadcastIncompleteFilter', {
      logGroup: finalizeLogGroup,
      metricNamespace: 'SecretSanta/Party',
      metricName: 'ResultsBroadcastIncomplete',
      filterPattern: FilterPattern.stringValue('$.event', '=', 'ws_results_broadcast_incomplete'),
      metricValue: '1',
      defaultValue: 0,
    });
    const incompleteBroadcastAlarm = new Alarm(this, 'ResultsBroadcastIncompleteAlarm', {
      alarmName: `${config.stackPrefix}-ResultsBroadcastIncomplete`,
      alarmDescription: 'Triggered when FinalizeFn hits failed WebSocket deliveries during results broadcast',
      metric: incompleteBroadcastFilter.metric({ period: oneMinute, statistic: 'Sum' }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    this.alarms = [
      lambdaErrorsAlarm,
      lambdaThrottlesAlarm,
      finalizeDurationAlarm,
      hotPathDurationAlarm,
      wsIntegrationErrorAlarm,
      wsExecutionErrorAlarm,
      dynamoThrottleAlarm,
      stepFunctionsFailureAlarm,
      failedFinalizeAlarm,
      incompleteBroadcastAlarm,
    ];
  }
}
