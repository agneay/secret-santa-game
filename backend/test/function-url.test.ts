import { App, Stack } from 'aws-cdk-lib';
import { describe, expect, it } from 'vitest';
import { readStageConfig } from '../lib/config';
import { regionFromFunctionUrl } from '../lambda/shared/function-url';

describe('regionFromFunctionUrl', () => {
  it('reads the Region from a function URL hostname', () => {
    expect(regionFromFunctionUrl('abc123xyz.lambda-url.ap-southeast-2.on.aws')).toBe('ap-southeast-2');
    expect(regionFromFunctionUrl('ABC123.lambda-url.us-east-1.on.aws')).toBe('us-east-1');
  });

  it('rejects hostnames that are not function URLs', () => {
    expect(() => regionFromFunctionUrl('example.com')).toThrow(/Not a Lambda function URL/);
    expect(() => regionFromFunctionUrl('abc.execute-api.ap-southeast-2.amazonaws.com')).toThrow();
  });
});

describe('readStageConfig aiRegion', () => {
  const config = (context: Record<string, string>) => readStageConfig(new Stack(new App({ context })));

  it('is empty in mock mode', () => {
    expect(config({ aiBaseUrl: '' }).aiRegion).toBe('');
  });

  it("comes from account D's function URL", () => {
    expect(config({ aiBaseUrl: 'https://abc123.lambda-url.ap-southeast-2.on.aws/' }).aiRegion).toBe('ap-southeast-2');
  });

  it('fails at synth for a URL that is not a function URL', () => {
    expect(() => config({ aiBaseUrl: 'https://example.com' })).toThrow(/Not a Lambda function URL/);
  });
});
