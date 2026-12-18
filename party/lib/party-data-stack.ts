import { CfnOutput, Stack, StackProps } from 'aws-cdk-lib';
import { Table } from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';
import { PartyStageConfig } from './config';
import { LeaderboardTable } from './constructs/leaderboard-table';
import { PartyStateTable } from './constructs/party-state-table';
import { applyRuntimePermissionsBoundary } from './permissions-boundary';

export interface PartyDataStackProps extends StackProps {
  config: PartyStageConfig;
}

export class PartyDataStack extends Stack {
  readonly partyStateTable: Table;
  readonly leaderboardTable: Table;

  constructor(scope: Construct, id: string, props: PartyDataStackProps) {
    super(scope, id, props);
    const { config } = props;

    applyRuntimePermissionsBoundary(this, config.permissionsBoundaryArn);

    const partyState = new PartyStateTable(this, 'PartyState', { config });
    const leaderboard = new LeaderboardTable(this, 'Leaderboard', { config });

    this.partyStateTable = partyState.table;
    this.leaderboardTable = leaderboard.table;

    new CfnOutput(this, 'PartyStateTableName', {
      value: this.partyStateTable.tableName,
      description: 'DynamoDB table for temporary party state, token hashes, and WebSocket connections',
    });
    new CfnOutput(this, 'LeaderboardTableName', {
      value: this.leaderboardTable.tableName,
      description: 'DynamoDB table for group leaderboard scores and badges',
    });
  }
}
