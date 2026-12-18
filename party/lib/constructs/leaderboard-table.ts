import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';
import { PartyStageConfig } from '../config';

export interface LeaderboardTableProps {
  config: PartyStageConfig;
}

/**
 * DynamoDB Leaderboard table for persisting per-group player scores and badges.
 *
 * Access pattern:
 * - Query all entries for a group: Query groupId = :groupId (sorted by score in application code)
 */
export class LeaderboardTable extends Construct {
  readonly table: Table;

  constructor(scope: Construct, id: string, props: LeaderboardTableProps) {
    super(scope, id);
    const { config } = props;

    this.table = new Table(this, 'Table', {
      tableName: `${config.stackPrefix}-Leaderboard`,
      partitionKey: { name: 'groupId', type: AttributeType.STRING },
      sortKey: { name: 'userId', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: config.removalPolicy,
      deletionProtection: config.deletionProtection,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: config.isDemo },
    });
  }
}
