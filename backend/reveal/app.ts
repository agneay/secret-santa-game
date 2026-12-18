#!/usr/bin/env node
/**
 * Stand-alone synth check for the reveal stack, with placeholder tables and API.
 * The real deploy goes through backend/bin/app.ts (see README). Not used in production.
 *   npx cdk synth --app "npx tsx reveal/app.ts"   (run from backend/)
 */
import { App, Stack, Tags } from 'aws-cdk-lib';
import { AttributeType, Table } from 'aws-cdk-lib/aws-dynamodb';
import { readStageConfig } from '../lib/config';
import type { Tables } from '../lib/data-stack';
import { RevealStack } from './lib/reveal-stack';

const app = new App();
const config = readStageConfig(app);
const env = { account: process.env.CDK_DEFAULT_ACCOUNT ?? '111111111111', region: 'us-east-1' };
const fake = new Stack(app, 'RevealSynthCheck-Data', { env });
const t = (name: string, sk?: string) =>
  new Table(fake, name, { partitionKey: { name: name === 'Groups' ? 'id' : 'groupId', type: AttributeType.STRING }, ...(sk ? { sortKey: { name: sk, type: AttributeType.STRING } } : {}) });
const tables = {
  groups: t('Groups'),
  members: t('Members', 'userId'),
  wishlists: t('Wishlists', 'userId'),
  assignments: t('Assignments', 'giverId'),
  partyTickets: t('PartyTickets', 'userId'),
} as unknown as Tables;

new RevealStack(app, 'RevealSynthCheck-Reveal', {
  env,
  config,
  tables,
  graphqlUrl: 'https://example.appsync-api.us-east-1.amazonaws.com/graphql',
  graphqlApiArn: 'arn:aws:appsync:us-east-1:111111111111:apis/exampleapiid',
});
Tags.of(app).add('project', 'secret-santa');
