import * as path from 'path';
import { Duration } from 'aws-cdk-lib';
import { ITable } from 'aws-cdk-lib/aws-dynamodb';
import { AccountPrincipal, ArnPrincipal, IPrincipal } from 'aws-cdk-lib/aws-iam';
import { Architecture, FunctionUrl, FunctionUrlAuthType, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup } from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';
import { PartyStageConfig } from '../config';

export interface PartyHttpApiProps {
  config: PartyStageConfig;
  partyStateTable: ITable;
  leaderboardTable: ITable;
  wsEndpoint: string;
}

const LAMBDA_ROOT = path.join(__dirname, '..', '..', 'lambda');

function resolvePrincipals(roleArns: string[], accountId?: string): IPrincipal[] {
  if (roleArns.length > 0) {
    return roleArns.map((arn) => new ArnPrincipal(arn));
  }
  if (accountId) {
    return [new AccountPrincipal(accountId)];
  }
  return [];
}

function grantCrossAccountUrlInvoke(fn: NodejsFunction, principals: IPrincipal[], prefix: string): void {
  principals.forEach((principal, i) => {
    fn.addPermission(`${prefix}Url${i}`, {
      principal,
      action: 'lambda:InvokeFunctionUrl',
      functionUrlAuthType: FunctionUrlAuthType.AWS_IAM,
    });
    fn.addPermission(`${prefix}Invoke${i}`, {
      principal,
      action: 'lambda:InvokeFunction',
    });
  });
}

export class PartyHttpApi extends Construct {
  readonly createPartyFn: NodejsFunction;
  readonly leaderboardFn: NodejsFunction;
  readonly createPartyUrl: FunctionUrl;
  readonly leaderboardUrl: FunctionUrl;
  readonly allowedPartyCallers: string;
  readonly allowedLeaderboardCallers: string;

  constructor(scope: Construct, id: string, props: PartyHttpApiProps) {
    super(scope, id);
    const { config, partyStateTable, leaderboardTable, wsEndpoint } = props;

    this.createPartyFn = new NodejsFunction(this, 'CreatePartyFn', {
      entry: path.join(LAMBDA_ROOT, 'api', 'create-party.ts'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        PARTY_STATE_TABLE: partyStateTable.tableName,
        PARTY_WS_ENDPOINT: wsEndpoint,
        MOCK: config.mock ? 'true' : 'false',
      },
      logGroup: new LogGroup(this, 'CreatePartyFnLogs', {
        retention: config.logRetention,
        removalPolicy: config.removalPolicy,
      }),
      bundling: { minify: true, sourceMap: true, target: 'node22' },
    });

    this.leaderboardFn = new NodejsFunction(this, 'LeaderboardFn', {
      entry: path.join(LAMBDA_ROOT, 'api', 'get-leaderboard.ts'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 256,
      timeout: Duration.seconds(10),
      environment: {
        LEADERBOARD_TABLE: leaderboardTable.tableName,
        MOCK: config.mock ? 'true' : 'false',
      },
      logGroup: new LogGroup(this, 'LeaderboardFnLogs', {
        retention: config.logRetention,
        removalPolicy: config.removalPolicy,
      }),
      bundling: { minify: true, sourceMap: true, target: 'node22' },
    });

    // Strict least-privilege table grants: LeaderboardFn has zero access to PartyState/token hashes.
    partyStateTable.grant(
      this.createPartyFn,
      'dynamodb:GetItem',
      'dynamodb:Query',
      'dynamodb:PutItem',
      'dynamodb:UpdateItem',
      'dynamodb:ConditionCheckItem',
    );
    leaderboardTable.grant(this.leaderboardFn, 'dynamodb:Query');

    this.createPartyUrl = this.createPartyFn.addFunctionUrl({ authType: FunctionUrlAuthType.AWS_IAM });
    this.leaderboardUrl = this.leaderboardFn.addFunctionUrl({ authType: FunctionUrlAuthType.AWS_IAM });

    const partyPrincipals = resolvePrincipals(config.callerRoleArns, config.callerAccountId);
    const lbPrincipals = resolvePrincipals(config.leaderboardCallerRoleArns, config.callerAccountId);

    grantCrossAccountUrlInvoke(this.createPartyFn, partyPrincipals, 'PartyCaller');
    grantCrossAccountUrlInvoke(this.leaderboardFn, lbPrincipals, 'LeaderboardCaller');

    this.allowedPartyCallers = config.callerRoleArns.length
      ? config.callerRoleArns.join(',')
      : config.callerAccountId ?? 'none (same-account IAM only)';
    this.allowedLeaderboardCallers = config.leaderboardCallerRoleArns.length
      ? config.leaderboardCallerRoleArns.join(',')
      : config.callerAccountId ?? 'none (same-account IAM only)';
  }
}
