import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';
import { PartyStageConfig } from '../config';

export interface PartyStateTableProps {
  config: PartyStageConfig;
}

/**
 * Single-table DynamoDB store for temporary party state, player join-token hashes,
 * and active WebSocket connections.
 *
 * Access patterns (zero GSIs needed):
 * 1. Find open party for a group: GetItem PK=GROUP#<groupId>, SK=PARTY
 * 2. Read party metadata & TTL:  GetItem PK=PARTY#<partyId>, SK=META
 * 3. List/verify players:        Query   PK=PARTY#<partyId>, begins_with(SK, "PLAYER#")
 * 4. Read single player record:  GetItem PK=PARTY#<partyId>, SK=PLAYER#<userId>
 * 5. Resolve WebSocket conn:     GetItem PK=CONN#<connectionId>, SK=META
 */
export class PartyStateTable extends Construct {
  readonly table: Table;

  constructor(scope: Construct, id: string, props: PartyStateTableProps) {
    super(scope, id);
    const { config } = props;

    this.table = new Table(this, 'Table', {
      tableName: `${config.stackPrefix}-State`,
      partitionKey: { name: 'PK', type: AttributeType.STRING },
      sortKey: { name: 'SK', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: config.removalPolicy,
      deletionProtection: config.deletionProtection,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: config.isDemo },
    });
  }
}
