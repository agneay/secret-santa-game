#!/usr/bin/env node
import { App, Tags } from 'aws-cdk-lib';
import { AiStack } from '../lib/ai-stack';

const app = new App();
const ctx = (key: string): string => String(app.node.tryGetContext(key) ?? '').trim();

const stage = ctx('stage') || 'sandbox';

// Each project in the new AWS experience is pinned to one Region (account D: ap-southeast-2).
// Taken from the profile, or set it with -c region=<region>.
const region = ctx('region') || process.env.CDK_DEFAULT_REGION || 'ap-southeast-2';
new AiStack(app, `SecretSanta-${stage}-Ai`, {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region },
  stage,
  mock: ctx('mock') === 'true',
  modelId: ctx('modelId') || 'amazon.nova-micro-v1:0',
  voiceId: ctx('voiceId') || 'Matthew',
  geminiFallback: ctx('geminiFallback') === 'true',
  geminiModel: ctx('geminiModel') || 'gemini-3.5-flash-lite',
  corsOrigins: ctx('corsOrigins').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean).map((o) => {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o)) throw new Error(`corsOrigins: "${o}" must be an https:// origin with no path`);
    return o;
  }),
  callerAccountId: ctx('callerAccountId'),
  callerRoleArns: ctx('callerRoleArns').split(',').map((s) => s.trim()).filter(Boolean),
  description: 'Secret Santa: AI API (POST /ideas with Bedrock, POST /voice with Polly), IAM-auth function URL',
});

Tags.of(app).add('project', 'secret-santa');
Tags.of(app).add('owner', 'deeraj');
Tags.of(app).add('stage', stage);
