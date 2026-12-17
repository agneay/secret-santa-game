/**
 * SigV4 smoke test for the deployed Party API (AWS_IAM Lambda Function URLs).
 * Usage:
 *   npx tsx scripts/sigv4-test.ts <CreatePartyUrl> <LeaderboardUrl>
 * Checks: signed POST /party returns 200 with wss:// endpoint + tokens (never logged),
 * signed GET /leaderboard returns 200, and unsigned requests return 403.
 */
import { Sha256 } from '@aws-crypto/sha256-js';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';

const createUrl = (process.argv[2] ?? process.env.PARTY_CREATE_URL ?? '').replace(/\/+$/, '');
const leaderboardUrl = (process.argv[3] ?? process.env.PARTY_LEADERBOARD_URL ?? '').replace(/\/+$/, '');

if (!createUrl || !leaderboardUrl) {
  console.error('Usage: npx tsx scripts/sigv4-test.ts <CreatePartyUrl> <LeaderboardUrl>');
  process.exit(2);
}

function regionFromUrl(raw: string): string {
  const host = new URL(raw).hostname;
  const parts = host.split('.');
  if (parts.length < 4 || parts[1] !== 'lambda-url') {
    throw new Error(`Expected Lambda Function URL, got "${host}"`);
  }
  return parts[2];
}

async function signedRequest(
  baseUrl: string,
  method: 'GET' | 'POST',
  path: string,
  query: Record<string, string>,
  body: unknown,
  sign: boolean,
): Promise<Response> {
  const url = new URL(baseUrl + path);
  for (const [k, v] of Object.entries(query)) {
    url.searchParams.set(k, v);
  }
  const payload = body === undefined ? undefined : JSON.stringify(body);
  let headers: Record<string, string> = {
    host: url.hostname,
    ...(payload !== undefined ? { 'content-type': 'application/json' } : {}),
  };

  if (sign) {
    const signer = new SignatureV4({
      service: 'lambda',
      region: regionFromUrl(baseUrl),
      credentials: defaultProvider(),
      sha256: Sha256,
    });
    const signed = await signer.sign({
      method,
      protocol: url.protocol,
      hostname: url.hostname,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers,
      body: payload,
    });
    headers = signed.headers as Record<string, string>;
  }

  const { host: _h, ...sendHeaders } = headers;
  void _h;
  return fetch(url, { method, headers: sendHeaders, body: payload });
}

let failed = 0;
const check = (ok: boolean, label: string, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
  if (!ok) failed++;
};

(async () => {
  const createRes = await signedRequest(
    createUrl,
    'POST',
    '/party',
    {},
    { groupId: 'g-smoke', playerIds: ['u-1', 'u-2', 'u-3'] },
    true,
  );
  const created = (await createRes.json().catch(() => ({}))) as {
    gameSessionId?: string;
    endpoint?: string;
    expiresAt?: string;
    playerSessionIds?: Record<string, string>;
  };
  check(
    createRes.status === 200 &&
      Boolean(created.gameSessionId) &&
      typeof created.endpoint === 'string' &&
      created.endpoint.startsWith('wss://') &&
      Boolean(created.expiresAt) &&
      Boolean(created.playerSessionIds?.['u-1']) &&
      Boolean(created.playerSessionIds?.['u-2']) &&
      Boolean(created.playerSessionIds?.['u-3']),
    'signed POST /party',
    `status ${createRes.status}, session=${created.gameSessionId ?? 'none'}`,
  );

  const lbRes = await signedRequest(leaderboardUrl, 'GET', '/leaderboard', { groupId: 'g-smoke' }, undefined, true);
  const lb = (await lbRes.json().catch(() => ({}))) as { groupId?: string; entries?: unknown[] };
  check(
    lbRes.status === 200 && lb.groupId === 'g-smoke' && Array.isArray(lb.entries),
    'signed GET /leaderboard',
    `status ${lbRes.status}, entries=${lb.entries?.length ?? 0}`,
  );

  const unsignedCreate = await signedRequest(
    createUrl,
    'POST',
    '/party',
    {},
    { groupId: 'g-smoke', playerIds: ['u-1', 'u-2'] },
    false,
  );
  check(unsignedCreate.status === 403, 'unsigned POST /party refused (403)', `status ${unsignedCreate.status}`);

  const unsignedLb = await signedRequest(leaderboardUrl, 'GET', '/leaderboard', { groupId: 'g-smoke' }, undefined, false);
  check(unsignedLb.status === 403, 'unsigned GET /leaderboard refused (403)', `status ${unsignedLb.status}`);

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
