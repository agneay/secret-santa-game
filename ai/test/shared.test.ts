import { describe, expect, it } from 'vitest';
import { BadRequest, curatedIdeas, ideasCacheKey, parseIdeasRequest, parseModelIdeas, parseVoiceRequest, santaSsml, voiceKey, topUpIdeas, MIN_IDEAS } from '../lambda/shared';

const req = { wishlist: ['books', 'filter coffee'], budget: 1000, currency: 'INR' };

describe('parseIdeasRequest', () => {
  it('accepts the contract shape', () => expect(parseIdeasRequest(req)).toEqual(req));
  it('rejects a bad budget or currency', () => {
    expect(() => parseIdeasRequest({ ...req, budget: -1 })).toThrow(BadRequest);
    expect(() => parseIdeasRequest({ ...req, currency: 'rupees' })).toThrow(BadRequest);
  });
  it('trims and caps items', () => {
    const r = parseIdeasRequest({ ...req, wishlist: Array(30).fill('x'.repeat(500)) });
    expect(r.wishlist).toHaveLength(20);
    expect(r.wishlist[0]).toHaveLength(100);
  });
});

describe('parseVoiceRequest', () => {
  it('rejects path tricks in ids', () => expect(() => parseVoiceRequest({ groupId: '../x', playerId: 'u', text: 'hi' })).toThrow(BadRequest));
  it('keys by group, player and text hash', () => {
    const k = voiceKey(parseVoiceRequest({ groupId: 'g-1', playerId: 'u-1', text: 'Ho ho ho!' }));
    expect(k).toMatch(/^voice\/g-1\/u-1\/santa1-[0-9a-f]{32}\.mp3$/);
  });
});

describe('parseModelIdeas', () => {
  it('keeps only ideas within budget, at most 5', () => {
    const raw = 'Sure! {"ideas":[{"name":"Novel","price":500},{"name":"Too dear","price":5000},' +
      [1, 2, 3, 4, 5].map((n) => `{"name":"I${n}","price":100}`).join(',') + ']}';
    const ideas = parseModelIdeas(raw, req)!;
    expect(ideas).toHaveLength(5);
    expect(ideas[0]).toBe('Novel (about INR 500)');
    expect(ideas.join()).not.toContain('Too dear');
  });
  it('returns null for junk', () => {
    expect(parseModelIdeas('no json here', req)).toBeNull();
    expect(parseModelIdeas('{"ideas":[{"name":"x","price":99999}]}', req)).toBeNull();
  });
});

describe('cache and fallback', () => {
  it('cache key ignores item order and case', () =>
    expect(ideasCacheKey(req)).toBe(ideasCacheKey({ ...req, wishlist: ['Filter Coffee', 'BOOKS'] })));
  it('curated ideas are at most 5', () => expect(curatedIdeas(req).length).toBeLessThanOrEqual(5));
});

describe('santaSsml', () => {
  it('turns the reveal line into a jolly, dramatic Santa line', () => {
    const ssml = santaSsml('Ho ho ho! You drew Prasanna!');
    expect(ssml).toMatch(/^<speak>.*<\/speak>$/);
    expect(ssml).toContain('<emphasis level="strong">Prasanna</emphasis>');
    expect(ssml).toContain('<break time="600ms"/>');
  });
  it('escapes names, so a player can not inject SSML', () => {
    const ssml = santaSsml('Ho ho ho! You drew <break time="10s"/> & Co!');
    expect(ssml).toContain('&lt;break time=&quot;10s&quot;/&gt; &amp; Co');
    expect(ssml).not.toContain('<break time="10s"/>');
  });
  it('still speaks other text, in the deep voice', () => {
    expect(santaSsml('Merry Christmas!')).toBe('<speak><prosody rate="90%" pitch="-10%">Merry Christmas!</prosody></speak>');
  });
  it('versions the cache key, so old-style clips are not reused', () => {
    expect(voiceKey({ groupId: 'g', playerId: 'u', text: 'x' })).toMatch(/\/santa1-[0-9a-f]{32}\.mp3$/);
  });
});

describe('topUpIdeas', () => {
  const r = { wishlist: ['books'], budget: 800, currency: 'INR' } as never;
  it('tops a thin model answer up to 4 with in-budget curated ideas', () => {
    const out = topUpIdeas(['Kindle cover (about INR 700)'], r);
    expect(out).toHaveLength(MIN_IDEAS);
    expect(out[0]).toBe('Kindle cover (about INR 700)');
    expect(out.slice(1).every((i) => !i.startsWith('Something from their wishlist'))).toBe(true);
  });
  it('leaves a full answer alone', () => {
    const five = ['a', 'b', 'c', 'd', 'e'];
    expect(topUpIdeas(five, r)).toBe(five);
  });
});
