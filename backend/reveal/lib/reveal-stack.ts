/**
 * Reveal-night workflow (owner: Deeraj), deployed into project A with Agneay's CDK app.
 *
 *   LoadGroup ─▶ AlreadyRevealed? ─yes─▶ Done
 *                     │no
 *                     ▼
 *   WarmVoices (Map, ≤5 at a time, best effort) ─▶ OpenParty (POST /party + openParty) ─▶ Done
 *
 * Any hard failure ends in RevealFailed and raises an alarm. openParty is one transaction,
 * so a failed run leaves the group DRAWN and the workflow can simply run again.
 * RevealTick (EventBridge Scheduler, every minute) starts the workflow for each DRAWN group
 * whose revealAt has arrived. Push comes next.
 */
import * as path from 'path';
import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps, Tags } from 'aws-cdk-lib';
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { ManagedPolicy, PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { ITopic } from 'aws-cdk-lib/aws-sns';
import {
  Choice,
  Condition,
  DefinitionBody,
  Fail,
  JsonPath,
  LogLevel,
  Map as MapState,
  Pass,
  StateMachine,
  StateMachineType,
  Succeed,
} from 'aws-cdk-lib/aws-stepfunctions';
import { LambdaInvoke } from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { Schedule, ScheduleExpression } from 'aws-cdk-lib/aws-scheduler';
import { LambdaInvoke as ScheduleLambdaInvoke } from 'aws-cdk-lib/aws-scheduler-targets';
import { Construct } from 'constructs';
import { regionFromFunctionUrl } from '../../lambda/shared/function-url';
import type { StageConfig } from '../../lib/config';
import type { Tables } from '../../lib/data-stack';

export interface RevealStackProps extends StackProps {
  config: StageConfig;
  tables: Tables;
  /** From ApiStack: api.graphqlUrl and api.arn. */
  graphqlUrl: string;
  graphqlApiArn: string;
  /** Optional: alarm notifications. */
  alarmTopic?: ITopic;
}

const LAMBDAS = path.join(__dirname, '..', 'lambda');

/**
 * Context keys: partyBaseUrl (empty = mock party) and partyAccountId (project C).
 * The demo stage refuses the mock, so real groups can never be revealed into a fake party.
 */
export function readPartyConfig(
  scope: Construct,
  config: Pick<StageConfig, 'stage' | 'isDemo'>,
): { partyBaseUrl: string; partyAccountId: string; partyRegion: string } {
  const get = (k: string) => String(scope.node.tryGetContext(k) ?? '').trim();
  const partyBaseUrl = get('partyBaseUrl').replace(/\/+$/, '');
  if (partyBaseUrl && !partyBaseUrl.startsWith('https://')) throw new Error('partyBaseUrl must start with https://');
  const partyRegion = partyBaseUrl ? regionFromFunctionUrl(new URL(partyBaseUrl).hostname) : '';
  const partyAccountId = get('partyAccountId');
  if (partyAccountId && !/^\d{12}$/.test(partyAccountId)) throw new Error('partyAccountId must be a 12-digit AWS account ID');
  if (partyBaseUrl && !partyAccountId) throw new Error('Set partyAccountId together with partyBaseUrl');
  if (config.isDemo && !partyBaseUrl) {
    throw new Error(
      `The ${config.stage} stage needs the real Party API: set -c partyBaseUrl=... -c partyAccountId=... ` +
        '(the mocked party is for sandbox only).',
    );
  }
  return { partyBaseUrl, partyAccountId, partyRegion };
}

export class RevealStack extends Stack {
  public readonly stateMachine: StateMachine;
  public readonly workerRole: Role;

  constructor(scope: Construct, id: string, props: RevealStackProps) {
    super(scope, id, props);
    const { config, tables } = props;
    const party = readPartyConfig(this, config);
    Tags.of(this).add('owner', 'deeraj', { priority: 200 });

    // One role for all three Lambdas, so teammates allow a single ARN on their function URLs.
    this.workerRole = new Role(this, 'RevealWorkerRole', {
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
      managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole')],
      description: 'Reveal-night workflow Lambdas: reads groups, calls /voice, /party and openParty',
    });
    const role = this.workerRole;
    tables.groups.grantReadData(role);
    tables.members.grantReadData(role);
    tables.assignments.grantReadData(role);
    role.addToPolicy(
      new PolicyStatement({ actions: ['appsync:GraphQL'], resources: [`${props.graphqlApiArn}/types/Mutation/fields/openParty`] }),
    );
    const allowFunctionUrls = (accountId: string, region: string) =>
      role.addToPolicy(
        new PolicyStatement({
          actions: ['lambda:InvokeFunctionUrl', 'lambda:InvokeFunction'],
          resources: [`arn:aws:lambda:${region || '*'}:${accountId}:function:*`],
        }),
      );
    if (config.aiBaseUrl && config.aiAccountId) allowFunctionUrls(config.aiAccountId, config.aiRegion);
    if (party.partyBaseUrl) allowFunctionUrls(party.partyAccountId, party.partyRegion);

    const env: Record<string, string> = {
      GROUPS_TABLE: tables.groups.tableName,
      MEMBERS_TABLE: tables.members.tableName,
      ASSIGNMENTS_TABLE: tables.assignments.tableName,
      GRAPHQL_URL: props.graphqlUrl,
      ...(config.aiBaseUrl ? { AI_BASE_URL: config.aiBaseUrl } : {}),
      ...(party.partyBaseUrl ? { PARTY_BASE_URL: party.partyBaseUrl } : {}),
    };
    const fn = (name: string, file: string, timeout: number) =>
      new NodejsFunction(this, name, {
        entry: path.join(LAMBDAS, file),
        runtime: Runtime.NODEJS_22_X,
        architecture: Architecture.ARM_64,
        memorySize: 256,
        timeout: Duration.seconds(timeout),
        role,
        environment: env,
        logGroup: new LogGroup(this, `${name}Logs`, { retention: RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }),
        bundling: { minify: true, sourceMap: true, target: 'node22' },
      });
    const loadFn = fn('LoadGroupFn', 'load-group.ts', 15);
    const voiceFn = fn('WarmVoiceFn', 'warm-voice.ts', 20);
    const partyFn = fn('OpenPartyFn', 'open-party.ts', 40);

    // ---------- State machine ----------
    const failed = new Fail(this, 'RevealFailed', { error: 'RevealFailed', cause: 'See the failed state for the error type' });

    const load = new LambdaInvoke(this, 'LoadGroup', { lambdaFunction: loadFn, payloadResponseOnly: true, retryOnServiceExceptions: true });
    load.addCatch(failed, { resultPath: '$.error' });

    const warmOne = new LambdaInvoke(this, 'WarmVoice', { lambdaFunction: voiceFn, payloadResponseOnly: true, retryOnServiceExceptions: true });
    warmOne.addRetry({ errors: ['UpstreamError'], maxAttempts: 2, interval: Duration.seconds(2), backoffRate: 2 });
    // Best effort: a clip that isn't warmed is made when the player first opens the reveal.
    warmOne.addCatch(new Pass(this, 'VoiceNotWarmed', { parameters: { 'warmed': false } }));

    const warmAll = new MapState(this, 'WarmVoices', {
      itemsPath: '$.playerIds',
      itemSelector: { 'groupId.$': '$.groupId', 'userId.$': '$$.Map.Item.Value' },
      maxConcurrency: 5,
      resultPath: JsonPath.DISCARD,
    });
    warmAll.itemProcessor(warmOne);

    const open = new LambdaInvoke(this, 'OpenParty', {
      lambdaFunction: partyFn,
      payloadResponseOnly: true,
      retryOnServiceExceptions: true,
    });
    open.addRetry({ errors: ['UpstreamError', 'InvalidPartyResponse', 'States.Timeout'], maxAttempts: 3, interval: Duration.seconds(3), backoffRate: 2 });
    open.addCatch(failed, { resultPath: '$.error' });

    const definition = load.next(
      new Choice(this, 'AlreadyRevealed?')
        .when(Condition.booleanEquals('$.alreadyRevealed', true), new Succeed(this, 'NothingToDo'))
        .otherwise(warmAll.next(open).next(new Succeed(this, 'PartyOpen'))),
    );

    this.stateMachine = new StateMachine(this, 'RevealWorkflow', {
      stateMachineType: StateMachineType.STANDARD,
      definitionBody: DefinitionBody.fromChainable(definition),
      timeout: Duration.minutes(10),
      // Errors only, and no inputs or outputs in the logs.
      logs: {
        destination: new LogGroup(this, 'RevealWorkflowLogs', { retention: RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }),
        level: LogLevel.ERROR,
        includeExecutionData: false,
      },
    });

    const alarm = new Alarm(this, 'RevealFailedAlarm', {
      metric: this.stateMachine.metricFailed({ period: Duration.minutes(5), statistic: 'Sum' }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
      alarmDescription: 'A reveal-night run failed. The group stays DRAWN; fix the cause and start the workflow again.',
    });
    if (props.alarmTopic) alarm.addAlarmAction(new SnsAction(props.alarmTopic));

    // ---------- Reveal tick: start reveals when revealAt arrives ----------
    // -c revealTick=false creates the schedule disabled (handy while testing by hand).
    const tickEnabled = String(this.node.tryGetContext('revealTick') ?? 'true').trim() !== 'false';
    const tickFn = new NodejsFunction(this, 'RevealTickFn', {
      entry: path.join(LAMBDAS, 'reveal-tick.ts'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(50), // finishes before the next tick
      environment: { GROUPS_TABLE: tables.groups.tableName, STATE_MACHINE_ARN: this.stateMachine.stateMachineArn },
      logGroup: new LogGroup(this, 'RevealTickFnLogs', { retention: RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }),
      bundling: { minify: true, sourceMap: true, target: 'node22' },
    });
    tables.groups.grantReadData(tickFn);
    this.stateMachine.grantStartExecution(tickFn);

    new Schedule(this, 'RevealTick', {
      description: 'Every minute: start the reveal for DRAWN groups whose revealAt has arrived',
      schedule: ScheduleExpression.rate(Duration.minutes(1)),
      target: new ScheduleLambdaInvoke(tickFn, { retryAttempts: 0 }), // the next tick is the retry
      enabled: tickEnabled,
    });

    const tickAlarm = new Alarm(this, 'RevealTickErrorsAlarm', {
      metric: tickFn.metricErrors({ period: Duration.minutes(5), statistic: 'Sum' }),
      threshold: 3,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
      alarmDescription: 'The reveal tick keeps failing, so scheduled reveals may not start.',
    });
    if (props.alarmTopic) tickAlarm.addAlarmAction(new SnsAction(props.alarmTopic));

    const out = (name: string, value: string, description: string) => new CfnOutput(this, name, { value, description });
    out('RevealStateMachineArn', this.stateMachine.stateMachineArn, 'Start with {"groupId":"..."}');
    out('RevealWorkerRoleArn', role.roleArn, 'Allow this role on POST /party (Prasanna) and POST /voice (Deeraj)');
    out('RevealPartyMode', party.partyBaseUrl ? 'live' : 'mock', 'Whether OpenParty calls the real Party API');
    out('RevealTickState', tickEnabled ? 'enabled (every minute)' : 'disabled', 'Starts reveals automatically at revealAt');
    out('RevealVoiceMode', config.aiBaseUrl ? 'live' : 'mock', 'Whether WarmVoices calls the AI API');
  }
}
