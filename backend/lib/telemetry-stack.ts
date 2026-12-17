import { Aws, CfnOutput, CfnResource, Duration, Size, Stack, StackProps } from 'aws-cdk-lib';
import { CfnDatabase, CfnTable } from 'aws-cdk-lib/aws-glue';
import { CfnWorkGroup } from 'aws-cdk-lib/aws-athena';
import { Compression, DeliveryStream, IDeliveryStream, S3Bucket } from 'aws-cdk-lib/aws-kinesisfirehose';
import { BlockPublicAccess, Bucket, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { Construct } from 'constructs';
import { StageConfig } from './config';

interface TelemetryStackProps extends StackProps {
  config: StageConfig;
}

/**
 * Game events (docs/integration-contracts.md, section 4) -> Firehose -> S3 (by date) -> Athena.
 * Clients send one JSON object per event; Firehose adds the newline between records.
 */
export class TelemetryStack extends Stack {
  readonly eventStream: IDeliveryStream;

  constructor(scope: Construct, id: string, props: TelemetryStackProps) {
    super(scope, id, props);
    const { config } = props;

    const bucket = new Bucket(this, 'Events', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: config.removalPolicy,
      autoDeleteObjects: !config.isDemo,
      lifecycleRules: [
        { prefix: 'events/', expiration: Duration.days(180) },
        { prefix: 'errors/', expiration: Duration.days(30) },
        { prefix: 'athena-results/', expiration: Duration.days(7) },
      ],
    });

    const stream = new DeliveryStream(this, 'EventStream', {
      destination: new S3Bucket(bucket, {
        dataOutputPrefix: 'events/dt=!{timestamp:yyyy-MM-dd}/',
        errorOutputPrefix: 'errors/!{firehose:error-output-type}/dt=!{timestamp:yyyy-MM-dd}/',
        bufferingInterval: Duration.seconds(60),
        bufferingSize: Size.mebibytes(5),
        compression: Compression.GZIP,
      }),
    });

    // Add a newline after each record, so every event is one line of JSON for Athena.
    // The L2 construct has no option for this built-in processor, so set it on the L1 resource.
    const cfnStream = stream.node.defaultChild as CfnResource;
    cfnStream.addPropertyOverride('ExtendedS3DestinationConfiguration.ProcessingConfiguration', {
      Enabled: true,
      Processors: [{ Type: 'AppendDelimiterToRecord', Parameters: [] }],
    });
    this.eventStream = stream;

    const databaseName = `secret_santa_${config.stage}`;
    const database = new CfnDatabase(this, 'EventsDatabase', {
      catalogId: Aws.ACCOUNT_ID,
      databaseInput: { name: databaseName, description: 'Secret Santa game events' },
    });

    // Partition projection: Athena works out the date folders itself, so there is no
    // crawler to run and no partitions to add.
    const eventsLocation = `s3://${bucket.bucketName}/events/`;
    const table = new CfnTable(this, 'EventsTable', {
      catalogId: Aws.ACCOUNT_ID,
      databaseName,
      tableInput: {
        name: 'game_events',
        tableType: 'EXTERNAL_TABLE',
        parameters: {
          classification: 'json',
          'projection.enabled': 'true',
          'projection.dt.type': 'date',
          'projection.dt.format': 'yyyy-MM-dd',
          'projection.dt.range': '2026-12-01,NOW',
          'projection.dt.interval': '1',
          'projection.dt.interval.unit': 'DAYS',
          'storage.location.template': `${eventsLocation}dt=\${dt}/`,
        },
        partitionKeys: [{ name: 'dt', type: 'string' }],
        storageDescriptor: {
          location: eventsLocation,
          inputFormat: 'org.apache.hadoop.mapred.TextInputFormat',
          outputFormat: 'org.apache.hadoop.hive.ql.io.HiveIgnoreKeyTextOutputFormat',
          serdeInfo: {
            serializationLibrary: 'org.openx.data.jsonserde.JsonSerDe',
            parameters: { 'ignore.malformed.json': 'true' },
          },
          columns: [
            { name: 'eventtype', type: 'string' },
            { name: 'playerid', type: 'string' },
            { name: 'groupid', type: 'string' },
            { name: 'ts', type: 'string' },
            { name: 'props', type: 'map<string,string>' },
          ],
        },
      },
    });
    table.addResourceDependency(database);

    // A workgroup with a per-query scan limit, so one bad query can't burn credit.
    const workGroup = new CfnWorkGroup(this, 'Queries', {
      name: `secret-santa-${config.stage}`,
      description: 'Queries over Secret Santa game events',
      recursiveDeleteOption: true,
      workGroupConfiguration: {
        enforceWorkGroupConfiguration: true,
        bytesScannedCutoffPerQuery: 1024 ** 3, // 1 GB
        resultConfiguration: { outputLocation: `s3://${bucket.bucketName}/athena-results/` },
      },
    });

    new CfnOutput(this, 'EventStreamName', { value: stream.deliveryStreamName });
    new CfnOutput(this, 'AthenaWorkGroup', { value: workGroup.name });
    new CfnOutput(this, 'AthenaTable', { value: `${databaseName}.game_events` });
  }
}
