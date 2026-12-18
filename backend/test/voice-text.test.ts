import { describe, expect, it } from 'vitest';
import { MAX_VOICE_TEXT, voiceLineText } from '../lambda/shared/voice-text';

describe('voiceLineText', () => {
  it('says the name as is when it fits', () => {
    expect(voiceLineText('Prasanna')).toBe('Ho ho ho! You drew Prasanna!');
  });

  it('collapses whitespace like the AI API does', () => {
    expect(voiceLineText('  Asha \n  Rao ')).toBe('Ho ho ho! You drew Asha Rao!');
  });

  it('has a friendly fallback for an empty name', () => {
    expect(voiceLineText('   ')).toBe('Ho ho ho! You drew someone special!');
  });

  it('shortens a long name to fit the 200-character limit', () => {
    const text = voiceLineText('x'.repeat(500));
    expect(text.length).toBeLessThanOrEqual(MAX_VOICE_TEXT);
    expect(text).toMatch(/^Ho ho ho! You drew x+…!$/);
  });

  it('never splits an emoji when shortening', () => {
    const text = voiceLineText('🎅'.repeat(150));
    expect(text.length).toBeLessThanOrEqual(MAX_VOICE_TEXT);
    expect(text).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/); // no lone high surrogate
    expect(text.endsWith('🎅…!')).toBe(true);
  });
});
