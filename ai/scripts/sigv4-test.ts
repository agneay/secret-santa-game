/**
 * Smoke test for the deployed AI API.
 *   npm run smoke -- <AiBaseUrl>          (uses your current AWS profile, e.g. AWS_PROFILE=deeraj-d)
 * Checks: signed /ideas works, signed /voice returns a playable MP3 link, unsigned request gets 403.
 */
import { Sha256 } from '@aws-crypto/sha256-js';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';
import { writeFileSync } from 'fs';

const base = (process.argv[2] ?? process.env.AI_BASE_URL ?? '').replace(/\/+$/, '');
if (!base) {
  console.error('Usage: npm run smoke -- https://<id>.lambda-url.<region>.on.aws');
  process.exit(2);
}

// Function URL host: <id>.lambda-url.<region>.on.aws. Sign for that Region.
const urlRegion = new URL(base).hostname.split('.')[2];
const signer = new SignatureV4({ service: 'lambda', region: urlRegion, credentials: defaultProvider(), sha256: Sha256 });

async function post(path: string, body: unknown, sign = true): Promise<Response> {
  const url = new URL(base + path);
  const payload = JSON.stringify(body);
  let headers: Record<string, string> = { host: url.hostname, 'content-type': 'application/json' };
  if (sign) {
    const signed = await signer.sign({ method: 'POST', protocol: url.protocol, hostname: url.hostname, path: url.pathname, headers, body: payload });
    headers = signed.headers as Record<string, string>;
  }
  const { host: _h, ...sendHeaders } = headers;
  void _h;
  return fetch(url, { method: 'POST', headers: sendHeaders, body: payload });
}

let failed = 0;
const check = (ok: boolean, label: string, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failed++;
};

(async () => {
  const ideasRes = await post('/ideas', { wishlist: ['books', 'filter coffee'], budget: 1000, currency: 'INR' });
  const ideas = (await ideasRes.json().catch(() => ({}))) as { ideas?: string[] };
  check(ideasRes.status === 200 && Array.isArray(ideas.ideas) && ideas.ideas.length > 0 && ideas.ideas.length <= 5, 'signed POST /ideas', `status ${ideasRes.status}`);
  ideas.ideas?.forEach((i) => console.log(`        - ${i}`));

  const voiceRes = await post('/voice', { groupId: 'g-smoke', playerId: 'u-smoke', text: 'Ho ho ho! You drew Prasanna!' });
  const voice = (await voiceRes.json().catch(() => ({}))) as { url?: string; expiresAt?: string };
  check(voiceRes.status === 200 && !!voice.url && !!voice.expiresAt, 'signed POST /voice', `status ${voiceRes.status}, expires ${voice.expiresAt}`);
  if (voice.url && !voice.url.includes('example.com/mock')) {
    const mp3 = await fetch(voice.url);
    const bytes = Buffer.from(await mp3.arrayBuffer());
    const ok = mp3.ok && (mp3.headers.get('content-type') ?? '').includes('audio') && bytes.length > 1000;
    check(ok, 'presigned MP3 downloads', `${bytes.length} bytes`);
    if (ok) {
      writeFileSync('smoke-voice.mp3', bytes);
      console.log('        saved smoke-voice.mp3: open it to hear Santa');
    }
  }

  const unsigned = await post('/ideas', { wishlist: ['x'], budget: 100, currency: 'INR' }, false);
  check(unsigned.status === 403, 'unsigned request is refused', `status ${unsigned.status}`);

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
