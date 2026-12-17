import { RemovalPolicy } from 'aws-cdk-lib';
import { Construct } from 'constructs';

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
  /** Optional address for alarm emails. */
  alarmEmail: string;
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
  const aiAccountId = get('aiAccountId');
  if (aiAccountId && !/^\d{12}$/.test(aiAccountId)) {
    throw new Error('aiAccountId must be a 12-digit AWS account ID');
  }

  const isDemo = stage === 'demo';
  return {
    stage,
    isDemo,
    removalPolicy: isDemo ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
    aiBaseUrl,
    aiAccountId,
    alarmEmail: get('alarmEmail'),
  };
}
