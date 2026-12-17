/**
 * Calls a Lambda function URL in another account (AuthType AWS_IAM), signed with SigV4
 * using this Lambda's own role. No API keys or shared secrets.
 */
import { Sha256 } from '@aws-crypto/sha256-js';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';
import { GameError } from './data';

const signer = new SignatureV4({
  service: 'lambda',
  region: process.env.AWS_REGION ?? 'us-east-1',
  credentials: defaultProvider(),
  sha256: Sha256,
});

export async function signedPostJson<T>(url: string, body: unknown, timeoutMs = 8000): Promise<T> {
  const target = new URL(url);
  const payload = JSON.stringify(body);

  const signed = await signer.sign({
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
