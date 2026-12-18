import { App } from 'aws-cdk-lib';
import { describe, expect, it } from 'vitest';
import { readPartyConfig } from '../lib/reveal-stack';

const sandbox = { stage: 'sandbox' as const, isDemo: false };
const demo = { stage: 'demo' as const, isDemo: true };
const live = { partyBaseUrl: 'https://xyz789.lambda-url.ap-south-1.on.aws/', partyAccountId: '333333333333' };

describe('readPartyConfig', () => {
  it('allows the mocked party in sandbox', () => {
    expect(readPartyConfig(new App(), sandbox).partyBaseUrl).toBe('');
  });

  it('refuses the mocked party in demo, so real groups never reveal into a fake party', () => {
    expect(() => readPartyConfig(new App(), demo)).toThrow(/demo stage needs the real Party API/);
  });

  it('accepts the real party in demo and reads its Region from the URL', () => {
    const cfg = readPartyConfig(new App({ context: live }), demo);
    expect(cfg).toEqual({ partyBaseUrl: 'https://xyz789.lambda-url.ap-south-1.on.aws', partyAccountId: '333333333333', partyRegion: 'ap-south-1' });
  });

  it('needs the account ID with the URL', () => {
    expect(() => readPartyConfig(new App({ context: { partyBaseUrl: live.partyBaseUrl } }), sandbox)).toThrow(/partyAccountId/);
  });
});
