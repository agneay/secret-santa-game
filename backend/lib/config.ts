import { RemovalPolicy } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { regionFromFunctionUrl } from '../lambda/shared/function-url';

export type Stage = 'sandbox' | 'demo';

export interface StageConfig {
  stage: Stage;
  isDemo: boolean;
  /** Sandbox data is thrown away on destroy; demo data is kept. */
  removalPolicy: RemovalPolicy;
  /** Base URL of Deeraj's AI API in account D. Empty means "return mock answers". */
  aiBaseUrl: string;
  /** Account D's ID, so our Lambdas may call its function URLs. */
  aiAccountId: string;
  /** Account D's Region, read from aiBaseUrl. It can differ from ours (D is ap-southeast-2). */
  aiRegion: string;
  /** Optional address for alarm emails. */
  alarmEmail: string;
  /** Prasanna's LeaderboardUrl function URL in account C. Empty means "return mock totals". */
  leaderboardUrl: string;
  /** Account C's Region, read from leaderboardUrl (C is ap-south-1). */
  leaderboardRegion: string;
  /** Account C's ID (the same -c partyAccountId the reveal workflow uses). */
  partyAccountId: string;
}

export function readStageConfig(scope: Construct): StageConfig {
  const get = (key: string): string => String(scope.node.tryGetContext(key) ?? '').trim();

  const stage = get('stage') || 'sandbox';
  if (stage !== 'sandbox' && stage !== 'demo') {
    throw new Error(`Unknown stage "${stage}". Use -c stage=sandbox or -c stage=demo.`);
  }

  const aiBaseUrl = get('aiBaseUrl').replace(/\/+$/, '');
  if (aiBaseUrl && !aiBaseUrl.startsWith('https://')) {
    throw new Error('aiBaseUrl must start with https://');
  }
  // Fail at synth, not at the first player's request, if this isn't a function URL:
  // the Lambdas read the Region to sign for from its hostname.
  const aiRegion = aiBaseUrl ? regionFromFunctionUrl(new URL(aiBaseUrl).hostname) : '';
  const aiAccountId = get('aiAccountId');
  if (aiAccountId && !/^\d{12}$/.test(aiAccountId)) {
    throw new Error('aiAccountId must be a 12-digit AWS account ID');
  }

  const leaderboardUrl = get('leaderboardUrl').replace(/\/+$/, '').replace(/\/leaderboard$/, '');
  if (leaderboardUrl && !leaderboardUrl.startsWith('https://')) {
    throw new Error('leaderboardUrl must start with https://');
  }
  const leaderboardRegion = leaderboardUrl ? regionFromFunctionUrl(new URL(leaderboardUrl).hostname) : '';
  const partyAccountId = get('partyAccountId');
  if (partyAccountId && !/^\d{12}$/.test(partyAccountId)) {
    throw new Error('partyAccountId must be a 12-digit AWS account ID');
  }
  if (leaderboardUrl && !partyAccountId) {
    throw new Error('Set partyAccountId together with leaderboardUrl');
  }

  const isDemo = stage === 'demo';
  return {
    stage,
    isDemo,
    removalPolicy: isDemo ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    aiBaseUrl,
    aiAccountId,
    aiRegion,
    alarmEmail: get('alarmEmail'),
    leaderboardUrl,
    leaderboardRegion,
    partyAccountId,
  };
}
