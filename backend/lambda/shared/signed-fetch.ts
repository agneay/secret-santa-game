/**
 * Calls a Lambda function URL in another account (AuthType AWS_IAM), signed with SigV4
 * using this Lambda's own role. No API keys or shared secrets.
 *
 * Each project in the new AWS experience has its own Region, so account D's function URLs
 * may live in a different Region from ours. SigV4 must be signed for the Region of the
 * function URL, not this Lambda's Region, so we read it from the URL's hostname.
 */
import { Sha256 } from '@aws-crypto/sha256-js';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';
import { GameError } from './data';
import { regionFromFunctionUrl } from './function-url';

const credentials = defaultProvider();
const signers = new Map<string, SignatureV4>();

function signerFor(region: string): SignatureV4 {
  let signer = signers.get(region);
  if (!signer) {
    signer = new SignatureV4({ service: 'lambda', region, credentials, sha256: Sha256 });
    signers.set(region, signer);
  }
  return signer;
}

export async function signedPostJson<T>(url: string, body: unknown, timeoutMs = 8000): Promise<T> {
  const target = new URL(url);
  const payload = JSON.stringify(body);

  const signed = await signerFor(regionFromFunctionUrl(target.hostname)).sign({
    method: 'POST',
    protocol: target.protocol,
    hostname: target.hostname,
    path: target.pathname,
    query: Object.fromEntries(target.searchParams),
    headers: { host: target.hostname, 'content-type': 'application/json' },
    body: payload,
  });

  // fetch sets Host itself; the signature already covers it.
  const { host: _host, ...headers } = signed.headers as Record<string, string>;
  void _host;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: payload,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    console.error(JSON.stringify({ event: 'ai_api_error', path: target.pathname, status: response.status }));
    throw new GameError('The AI service is unavailable right now. Try again in a moment.', 'UpstreamError');
  }
  return (await response.json()) as T;
}
