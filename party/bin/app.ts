#!/usr/bin/env node
import { App, Tags } from 'aws-cdk-lib';
import { readStageConfig } from '../lib/config';
import { PartyDataStack } from '../lib/party-data-stack';
import { PartyRealtimeStack } from '../lib/party-realtime-stack';

const app = new App();
const config = readStageConfig(app);
const env = {
  region: config.region,
  ...(config.account ? { account: config.account } : {}),
};

const dataStack = new PartyDataStack(app, `${config.stackPrefix}-Data`, {
  env,
  config,
  terminationProtection: config.deletionProtection,
  description: 'Secret Santa Party: DynamoDB tables for temporary party state and leaderboard',
});

new PartyRealtimeStack(app, `${config.stackPrefix}-Realtime`, {
  env,
  config,
  partyStateTable: dataStack.partyStateTable,
  leaderboardTable: dataStack.leaderboardTable,
  description: 'Secret Santa Party: Party API, WebSocket game routes, and Step Functions round timer',
});

// Note: readStageConfig enforces fail-closed permissionsBoundaryArn validation by default
// (unless sandbox explicitly sets `-c allowUnboundedSandbox=true`). When configured,
// PartyDataStack and PartyRealtimeStack apply `PermissionsBoundary.of(this).apply(...)`
// at stack scope so CloudFormation-created runtime roles are bounded without touching
// external CDK bootstrap roles.
Tags.of(app).add('project', 'secret-santa');
Tags.of(app).add('owner', 'prasanna');
Tags.of(app).add('stage', config.stage);
