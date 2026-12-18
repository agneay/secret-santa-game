#!/usr/bin/env node
import { App, Tags } from 'aws-cdk-lib';
import { ApiStack } from '../lib/api-stack';
import { DataStack } from '../lib/data-stack';
import { readStageConfig } from '../lib/config';
import { TelemetryStack } from '../lib/telemetry-stack';
import { RevealStack } from '../reveal/lib/reveal-stack';

const app = new App();
const config = readStageConfig(app);

// Every project in the new AWS experience is pinned to one Region; ours is us-east-1.
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-east-1' };
const prefix = `SecretSanta-${config.stage}`;

const data = new DataStack(app, `${prefix}-Data`, {
  env,
  config,
  terminationProtection: config.isDemo,
  description: 'Secret Santa: DynamoDB tables (groups, members, wishlists, assignments, party tickets)',
});

const telemetry = new TelemetryStack(app, `${prefix}-Telemetry`, {
  env,
  config,
  description: 'Secret Santa: game events through Firehose to S3, queried with Athena',
});

const api = new ApiStack(app, `${prefix}-Api`, {
  env,
  config,
  tables: data.tables,
  eventStream: telemetry.eventStream,
  description: 'Secret Santa: Cognito, AppSync GraphQL API, draw and dropout Lambdas',
});

// Reveal-night workflow (owner: Deeraj, backend/reveal/). Without -c partyBaseUrl it uses a
// mocked party, which only the sandbox allows: demo synth fails until the real Party API is set.
new RevealStack(app, `${prefix}-Reveal`, {
  env,
  config,
  tables: data.tables,
  graphqlUrl: api.api.graphqlUrl,
  graphqlApiArn: api.api.arn,
  alarmTopic: api.alarmTopic,
  description: 'Secret Santa: reveal-night workflow (Deeraj)',
});

Tags.of(app).add('project', 'secret-santa');
Tags.of(app).add('owner', 'agneay');
Tags.of(app).add('stage', config.stage);
