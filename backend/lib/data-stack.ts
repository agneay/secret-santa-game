import { Stack, StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, ProjectionType, Table, TableProps } from 'aws-cdk-lib/aws-dynamodb';
import { Construct } from 'constructs';
import { StageConfig } from './config';

export interface Tables {
  /** PK id. One item per group: name, budget, organiser, off-limits pairs, status, revealAt. */
  groups: Table;
  /** PK groupId, SK userId. Index byUser (userId, groupId) answers "my groups". */
  members: Table;
  /** PK groupId, SK userId. Read only with the caller's own userId. */
  wishlists: Table;
  /** PK groupId, SK giverId. Read only with the caller's own userId. */
  assignments: Table;
  /** PK groupId, SK userId. Deleted automatically (TTL on expiresAt) after reveal night. */
  partyTickets: Table;
}

export const MEMBERS_BY_USER_INDEX = 'byUser';

interface DataStackProps extends StackProps {
  config: StageConfig;
}

export class DataStack extends Stack {
  readonly tables: Tables;

  constructor(scope: Construct, id: string, props: DataStackProps) {
    super(scope, id, props);
    const { config } = props;

    // On-demand billing: nothing runs by the hour, and an idle table costs nothing but storage.
    const common: Partial<TableProps> = {
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: config.removalPolicy,
      deletionProtection: config.isDemo,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: config.isDemo },
    };
    const str = AttributeType.STRING;

    const groups = new Table(this, 'Groups', { ...common, partitionKey: { name: 'id', type: str } });

    const members = new Table(this, 'Members', {
      ...common,
      partitionKey: { name: 'groupId', type: str },
      sortKey: { name: 'userId', type: str },
    });
    members.addGlobalSecondaryIndex({
      indexName: MEMBERS_BY_USER_INDEX,
      partitionKey: { name: 'userId', type: str },
      sortKey: { name: 'groupId', type: str },
      projectionType: ProjectionType.KEYS_ONLY,
    });

    const wishlists = new Table(this, 'Wishlists', {
      ...common,
      partitionKey: { name: 'groupId', type: str },
      sortKey: { name: 'userId', type: str },
    });

    const assignments = new Table(this, 'Assignments', {
      ...common,
      partitionKey: { name: 'groupId', type: str },
      sortKey: { name: 'giverId', type: str },
    });

    const partyTickets = new Table(this, 'PartyTickets', {
      ...common,
      partitionKey: { name: 'groupId', type: str },
      sortKey: { name: 'userId', type: str },
      timeToLiveAttribute: 'expiresAt',
    });

    this.tables = { groups, members, wishlists, assignments, partyTickets };
  }
}
