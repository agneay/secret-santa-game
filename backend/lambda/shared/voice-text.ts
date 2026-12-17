/**
 * The line Santa speaks on reveal night. Account D's POST /voice rejects text over
 * 200 characters (counted after collapsing whitespace), so long display names are shortened.
 * No dependencies, so it unit-tests.
 */
export const MAX_VOICE_TEXT = 200;
const PREFIX = 'Ho ho ho! You drew ';
const SUFFIX = '!';
const ELLIPSIS = '…';

export function voiceLineText(receiverName: string): string {
  let name = (receiverName ?? '').replace(/\s+/g, ' ').trim() || 'someone special';
  const room = MAX_VOICE_TEXT - PREFIX.length - SUFFIX.length;
  if (name.length > room) {
    // Cut on whole code points, so an emoji or accented letter is never split in half.
    const chars = Array.from(name);
    while (chars.join('').length > room - ELLIPSIS.length) chars.pop();
    name = chars.join('').trimEnd() + ELLIPSIS;
  }
  return `${PREFIX}${name}${SUFFIX}`;
}
