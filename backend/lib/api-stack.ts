import * as path from 'path';
import { CfnOutput, Duration, Stack, StackProps } from 'aws-cdk-lib';
import {
  AppsyncFunction,
  AuthorizationType,
  BaseDataSource,
  Code,
  Definition,
  FieldLogLevel,
  FunctionRuntime,
  GraphqlApi,
  LambdaDataSource,
} from 'aws-cdk-lib/aws-appsync';
import { Alarm, ComparisonOperator, Metric, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import {
  AccountRecovery,
  CfnIdentityPool,
  CfnIdentityPoolRoleAttachment,
  FeaturePlan,
  UserPool,
} from 'aws-cdk-lib/aws-cognito';
import { Effect, FederatedPrincipal, PolicyStatement, Role } from 'aws-cdk-lib/aws-iam';
import { IDeliveryStream } from 'aws-cdk-lib/aws-kinesisfirehose';
import { Architecture, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Topic } from 'aws-cdk-lib/aws-sns';
import { EmailSubscription } from 'aws-cdk-lib/aws-sns-subscriptions';
import { Construct } from 'constructs';
import { StageConfig } from './config';
import { Tables } from './data-stack';

interface ApiStackProps extends StackProps {
  config: StageConfig;
  tables: Tables;
  eventStream: IDeliveryStream;
}

const RESOLVERS = path.join(__dirname, '..', 'resolvers');
const LAMBDAS = path.join(__dirname, '..', 'lambda');

/** Inline pipeline code that sets the checks a pipeline's functions enforce, then returns the last result. */
function pipelineCode(stash: Record<string, unknown> = {}): Code {
  const assignments = Object.entries(stash)
    .map(([key, value]) => `ctx.stash.${key} = ${JSON.stringify(value)};`)
    .join(' ');
  return Code.fromInline(
    `export function request(ctx) { ${assignments} return {}; }\n` +
      'export function response(ctx) { return ctx.prev.result; }\n',
  );
}

export class ApiStack extends Stack {
  /** The game's GraphQL API. The reveal workflow calls its IAM-only openParty mutation. */
  public readonly api: GraphqlApi;
  /** Alarm notifications, when -c alarmEmail is set. Shared with the reveal workflow's alarm. */
  public readonly alarmTopic?: Topic;

  constructor(scope: Construct, id: string, props: ApiStackProps) {
    super(scope, id, props);
    const { config, tables } = props;

    // ---------- Sign-in ----------
    const userPool = new UserPool(this, 'Players', {
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { fullname: { required: true, mutable: true } },
      passwordPolicy: { minLength: 8, requireSymbols: false },
      accountRecovery: AccountRecovery.EMAIL_ONLY,
      featurePlan: FeaturePlan.LITE,
      removalPolicy: config.removalPolicy,
      deletionProtection: config.isDemo,
    });
    const userPoolClient = userPool.addClient('UnityClient', {
      generateSecret: false,
      // SRP for the game; USER_PASSWORD only so test scripts can sign in without a browser.
      authFlows: { userSrp: true, userPassword: true },
      preventUserExistenceErrors: true,
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
    });

    // Identity pool: short-lived AWS credentials for signed-in players, used only to send telemetry.
    const identityPool = new CfnIdentityPool(this, 'PlayerIdentities', {
      allowUnauthenticatedIdentities: false,
      cognitoIdentityProviders: [
        { clientId: userPoolClient.userPoolClientId, providerName: userPool.userPoolProviderName },
      ],
    });
    const playerRole = new Role(this, 'SignedInPlayerRole', {
      description: 'Signed-in players: may only send game events to the telemetry stream',
      assumedBy: new FederatedPrincipal(
        'cognito-identity.amazonaws.com',
        {
          StringEquals: { 'cognito-identity.amazonaws.com:aud': identityPool.ref },
          'ForAnyValue:StringLike': { 'cognito-identity.amazonaws.com:amr': 'authenticated' },
        },
        'sts:AssumeRoleWithWebIdentity',
      ),
    });
    props.eventStream.grantPutRecords(playerRole);
    new CfnIdentityPoolRoleAttachment(this, 'PlayerRoles', {
      identityPoolId: identityPool.ref,
      roles: { authenticated: playerRole.roleArn },
    });

    // ---------- GraphQL API ----------
    const api = new GraphqlApi(this, 'GameApi', {
      name: `secret-santa-${config.stage}`,
      definition: Definition.fromFile(path.join(__dirname, '..', 'schema.graphql')),
      authorizationConfig: {
        defaultAuthorization: { authorizationType: AuthorizationType.USER_POOL, userPoolConfig: { userPool } },
        additionalAuthorizationModes: [{ authorizationType: AuthorizationType.IAM }],
      },
      logConfig: { fieldLogLevel: FieldLogLevel.ERROR, retention: RetentionDays.ONE_WEEK },
      environmentVariables: {
        GROUPS_TABLE: tables.groups.tableName,
        MEMBERS_TABLE: tables.members.tableName,
        PARTY_TICKETS_TABLE: tables.partyTickets.tableName,
      },
    });
    this.api = api;

    const groupsDs = api.addDynamoDbDataSource('GroupsTable', tables.groups);
    const membersDs = api.addDynamoDbDataSource('MembersTable', tables.members);
    const wishlistsDs = api.addDynamoDbDataSource('WishlistsTable', tables.wishlists);
    const assignmentsDs = api.addDynamoDbDataSource('AssignmentsTable', tables.assignments);
    const ticketsDs = api.addDynamoDbDataSource('PartyTicketsTable', tables.partyTickets);
    // Transactions that span tables run through the Groups data source.
    tables.members.grantWriteData(groupsDs);
    tables.partyTickets.grantWriteData(groupsDs);

    const js = FunctionRuntime.JS_1_0_0;
    const fn = (name: string, dataSource: BaseDataSource): AppsyncFunction =>
      new AppsyncFunction(this, `Fn${name[0].toUpperCase()}${name.slice(1)}`, {
        api,
        name,
        dataSource,
        runtime: js,
        code: Code.fromAsset(path.join(RESOLVERS, 'functions', `${name}.js`)),
      });

    const getGroup = fn('getGroup', groupsDs);
    const requireMember = fn('requireMember', membersDs);
    const putMember = fn('putMember', membersDs);
    const setOffLimits = fn('setOffLimits', groupsDs);
    const setRevealAt = fn('setRevealAt', groupsDs);
    const setAvatar = fn('setAvatar', membersDs);
    const putWishlist = fn('putWishlist', wishlistsDs);
    const myGroupIds = fn('myGroupIds', membersDs);
    const batchGetGroups = fn('batchGetGroups', groupsDs);
    const writeTickets = fn('writeTickets', groupsDs);
    const getOwnWishlist = new AppsyncFunction(this, 'FnGetOwnWishlist', {
      api, name: 'getOwnWishlist', dataSource: wishlistsDs, runtime: js,
      code: Code.fromAsset(path.join(RESOLVERS, 'functions', 'getOwnItem.js')),
    });
    const getOwnAssignment = new AppsyncFunction(this, 'FnGetOwnAssignment', {
      api, name: 'getOwnAssignment', dataSource: assignmentsDs, runtime: js,
      code: Code.fromAsset(path.join(RESOLVERS, 'functions', 'getOwnItem.js')),
    });
    const getOwnTicket = new AppsyncFunction(this, 'FnGetOwnTicket', {
      api, name: 'getOwnTicket', dataSource: ticketsDs, runtime: js,
      code: Code.fromAsset(path.join(RESOLVERS, 'functions', 'getOwnItem.js')),
    });

    const pipeline = (typeName: string, fieldName: string, functions: AppsyncFunction[], stash?: Record<string, unknown>) =>
      api.createResolver(`${typeName}${fieldName}`, {
        typeName,
        fieldName,
        runtime: js,
        code: pipelineCode(stash),
        pipelineConfig: functions,
      });
    const unit = (typeName: string, fieldName: string, dataSource: BaseDataSource, file: string) =>
      dataSource.createResolver(`${typeName}${fieldName}`, {
        typeName,
        fieldName,
        runtime: js,
        code: Code.fromAsset(path.join(RESOLVERS, file)),
      });

    // Queries
    pipeline('Query', 'myGroups', [myGroupIds, batchGetGroups]);
    pipeline('Query', 'myWishlist', [getOwnWishlist], { ownerKey: 'userId' });
    pipeline('Query', 'myAssignment', [getOwnAssignment], { ownerKey: 'giverId' });
    pipeline('Query', 'myPartyTicket', [getOwnTicket], { ownerKey: 'userId' });
    unit('Group', 'members', membersDs, 'groupMembers.js');

    // Mutations
    unit('Mutation', 'createGroup', groupsDs, 'createGroup.js');
    pipeline('Mutation', 'joinGroup', [getGroup, putMember], { allowedStatus: ['OPEN'] });
    pipeline('Mutation', 'setOffLimits', [getGroup, setOffLimits], { requireOrganiser: true, allowedStatus: ['OPEN'] });
    pipeline('Mutation', 'setRevealAt', [getGroup, setRevealAt], { requireOrganiser: true, allowedStatus: ['OPEN', 'DRAWN'] });
    pipeline('Mutation', 'saveWishlist', [requireMember, putWishlist]);
    pipeline('Mutation', 'setAvatar', [getGroup, setAvatar]);
    pipeline('Mutation', 'openParty', [getGroup, writeTickets], { allowedStatus: ['DRAWN', 'REVEALED'] });

    // Subscriptions: only members may watch a group.
    unit('Subscription', 'onGroupUpdated', membersDs, 'onGroupUpdated.js');

    // ---------- Lambdas ----------
    const lambdaEnv = {
      GROUPS_TABLE: tables.groups.tableName,
      MEMBERS_TABLE: tables.members.tableName,
      WISHLISTS_TABLE: tables.wishlists.tableName,
      ASSIGNMENTS_TABLE: tables.assignments.tableName,
    };
    const lambda = (name: string, entry: string, timeout: Duration, extraEnv: Record<string, string> = {}) =>
      new NodejsFunction(this, name, {
        entry: path.join(LAMBDAS, entry),
        runtime: Runtime.NODEJS_22_X,
        architecture: Architecture.ARM_64,
        memorySize: 512,
        timeout,
        environment: { ...lambdaEnv, ...extraEnv },
        logGroup: new LogGroup(this, `${name}Logs`, {
          retention: RetentionDays.ONE_WEEK,
          removalPolicy: config.removalPolicy,
        }),
        bundling: { minify: true, sourceMap: true, target: 'node22' },
      });

    const drawFn = lambda('DrawFunction', 'draw.ts', Duration.seconds(15));
    const dropoutFn = lambda('DropoutFunction', 'dropout.ts', Duration.seconds(15));
    const aiEnv: Record<string, string> = config.aiBaseUrl ? { AI_BASE_URL: config.aiBaseUrl } : {};
    const giftIdeasFn = lambda('GiftIdeasFunction', 'gift-ideas.ts', Duration.seconds(15), aiEnv);
    const voiceLineFn = lambda('VoiceLineFunction', 'voice-line.ts', Duration.seconds(15), aiEnv);
    const leaderboardFn = lambda(
      'LeaderboardFunction',
      'leaderboard.ts',
      Duration.seconds(15),
      config.leaderboardUrl ? { LEADERBOARD_URL: config.leaderboardUrl } : {},
    );

    tables.groups.grantReadWriteData(drawFn);
    tables.members.grantReadData(drawFn);
    tables.assignments.grantWriteData(drawFn);

    tables.groups.grantReadData(dropoutFn);
    tables.members.grantReadWriteData(dropoutFn);
    tables.wishlists.grantWriteData(dropoutFn);
    tables.assignments.grantReadWriteData(dropoutFn);

    tables.groups.grantReadData(giftIdeasFn);
    tables.members.grantReadData(giftIdeasFn);
    tables.wishlists.grantReadData(giftIdeasFn);
    tables.assignments.grantReadData(giftIdeasFn);

    tables.groups.grantReadData(voiceLineFn);
    tables.assignments.grantReadData(voiceLineFn);

    tables.members.grantReadData(leaderboardFn);
    tables.wishlists.grantReadData(leaderboardFn);
    // Gift ideas use only the wishes the caller unlocked, which only the leaderboard function can work out.
    leaderboardFn.grantInvoke(giftIdeasFn);
    giftIdeasFn.addEnvironment('LEADERBOARD_FUNCTION_NAME', leaderboardFn.functionName);

    // Calling Deeraj's function URLs needs permission on both sides: here, and in his
    // resource policy in account D (he allows the role ARNs printed below).
    // Account D has its own Region (ap-southeast-2), so the ARN uses D's Region, not ours.
    if (config.aiAccountId) {
      const aiFunctions = `arn:aws:lambda:${config.aiRegion || '*'}:${config.aiAccountId}:function:*`;
      const invokeAiUrl = new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['lambda:InvokeFunctionUrl'],
        resources: [aiFunctions],
        conditions: { StringEquals: { 'lambda:FunctionUrlAuthType': 'AWS_IAM' } },
      });
      // Newer function URLs also check lambda:InvokeFunction on the caller.
      const invokeAiFn = new PolicyStatement({
        effect: Effect.ALLOW,
        actions: ['lambda:InvokeFunction'],
        resources: [aiFunctions],
      });
      for (const fn of [giftIdeasFn, voiceLineFn]) {
        fn.addToRolePolicy(invokeAiUrl);
        fn.addToRolePolicy(invokeAiFn);
      }
    }

    // Prasanna's GET /leaderboard in account C (ap-south-1). He allows LeaderboardRoleArn below
    // with -c leaderboardCallerRoleArns.
    if (config.leaderboardUrl) {
      const partyFunctions = `arn:aws:lambda:${config.leaderboardRegion}:${config.partyAccountId}:function:*`;
      leaderboardFn.addToRolePolicy(
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ['lambda:InvokeFunctionUrl'],
          resources: [partyFunctions],
          conditions: { StringEquals: { 'lambda:FunctionUrlAuthType': 'AWS_IAM' } },
        }),
      );
      leaderboardFn.addToRolePolicy(
        new PolicyStatement({ effect: Effect.ALLOW, actions: ['lambda:InvokeFunction'], resources: [partyFunctions] }),
      );
    }

    const lambdaResolver = (typeName: string, fieldName: string, dataSource: LambdaDataSource) =>
      dataSource.createResolver(`${typeName}${fieldName}`, { typeName, fieldName });
    lambdaResolver('Mutation', 'runDraw', api.addLambdaDataSource('DrawLambda', drawFn));
    lambdaResolver('Mutation', 'dropOut', api.addLambdaDataSource('DropoutLambda', dropoutFn));
    lambdaResolver('Query', 'giftIdeas', api.addLambdaDataSource('GiftIdeasLambda', giftIdeasFn));
    lambdaResolver('Query', 'myVoiceLine', api.addLambdaDataSource('VoiceLineLambda', voiceLineFn));
    const leaderboardDs = api.addLambdaDataSource('LeaderboardLambda', leaderboardFn);
    lambdaResolver('Query', 'leaderboard', leaderboardDs);
    // The giver reads their giftee's wishlist, only after the kickoff, and only the wishes they
    // unlocked in the party. getOwnAssignment uses the caller's own ID.
    pipeline('Query', 'myGifteeWishlist', [getGroup, getOwnAssignment, fn('getGifteeWishlist', leaderboardDs)], {
      ownerKey: 'giverId',
      allowedStatus: ['REVEALED'],
    });

    // ---------- Alarms ----------
    const alarmTopic = config.alarmEmail ? new Topic(this, 'Alarms') : undefined;
    if (alarmTopic) alarmTopic.addSubscription(new EmailSubscription(config.alarmEmail));
    this.alarmTopic = alarmTopic;
    const alarm = (name: string, metric: Metric, description: string) => {
      const a = new Alarm(this, name, {
        metric,
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: TreatMissingData.NOT_BREACHING,
        alarmDescription: description,
      });
      if (alarmTopic) a.addAlarmAction(new SnsAction(alarmTopic));
    };
    for (const [name, f] of Object.entries({ drawFn, dropoutFn, giftIdeasFn, voiceLineFn, leaderboardFn })) {
      alarm(`${name}Errors`, f.metricErrors({ period: Duration.minutes(5), statistic: 'Sum' }), `${name} threw errors`);
    }
    alarm(
      'ApiServerErrors',
      new Metric({
        namespace: 'AWS/AppSync',
        metricName: '5XXError',
        dimensionsMap: { GraphQLAPIId: api.apiId },
        statistic: 'Sum',
        period: Duration.minutes(5),
      }),
      'The GraphQL API returned server errors',
    );

    // ---------- Outputs for teammates ----------
    const out = (name: string, value: string, description: string) => new CfnOutput(this, name, { value, description });
    out('Region', this.region, 'AWS Region for every client');
    out('GraphqlUrl', api.graphqlUrl, 'AppSync endpoint (Chetan, Deeraj)');
    out('GraphqlApiArn', api.arn, 'Grant appsync:GraphQL on this to the reveal workflow role (Deeraj)');
    out('UserPoolId', userPool.userPoolId, 'Cognito user pool (Chetan)');
    out('UserPoolClientId', userPoolClient.userPoolClientId, 'Cognito app client (Chetan)');
    out('IdentityPoolId', identityPool.ref, 'Cognito identity pool, for telemetry credentials (Chetan)');
    out('GiftIdeasRoleArn', giftIdeasFn.role!.roleArn, 'Allow this role on POST /ideas (Deeraj, account D)');
    out('VoiceLineRoleArn', voiceLineFn.role!.roleArn, 'Allow this role on POST /voice (Deeraj, account D)');
    out('AiMode', config.aiBaseUrl ? 'live' : 'mock', 'Whether giftIdeas and myVoiceLine call account D');
    out('LeaderboardRoleArn', leaderboardFn.role!.roleArn, 'Allow this role on GET /leaderboard (Prasanna, account C)');
    out('LeaderboardMode', config.leaderboardUrl ? 'live' : 'mock', 'Whether leaderboard calls account C');
  }
}
