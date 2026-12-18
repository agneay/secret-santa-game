/**
 * SigV4-signed JSON POSTs with this Lambda's own role: to Lambda function URLs in other
 * projects (Region read from the hostname) and to our own AppSync API.
 * Never logs request or response bodies: they carry names and join tokens.
 */
import { Sha256 } from '@aws-crypto/sha256-js';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';
import { regionFromFunctionUrl } from '../../../lambda/shared/function-url';
import { RevealError } from './party';

const credentials = defaultProvider();
const signers = new Map<string, SignatureV4>();

function signer(service: 'lambda' | 'appsync', region: string): SignatureV4 {
  const key = `${service}:${region}`;
  let s = signers.get(key);
  if (!s) {
    s = new SignatureV4({ service, region, credentials, sha256: Sha256 });
    signers.set(key, s);
  }
  return s;
}

async function signedPost(service: 'lambda' | 'appsync', region: string, url: string, body: unknown, what: string, timeoutMs: number): Promise<unknown> {
  const target = new URL(url);
  const payload = JSON.stringify(body);
  const signed = await signer(service, region).sign({
    method: 'POST',
    protocol: target.protocol,
    hostname: target.hostname,
    path: target.pathname,
    query: Object.fromEntries(target.searchParams),
    headers: { host: target.hostname, 'content-type': 'application/json' },
    body: payload,
  });
  const { host: _host, ...headers } = signed.headers as Record<string, string>;
  void _host;

  const res = await fetch(url, { method: 'POST', headers, body: payload, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    console.error(JSON.stringify({ event: 'upstream_error', target: what, status: res.status }));
    // 4xx other than throttling won't fix itself on retry; the state machine retries UpstreamError only.
    const retryable = res.status >= 500 || res.status === 429;
    throw new RevealError(retryable ? 'UpstreamError' : 'UpstreamRejected', `${what} returned HTTP ${res.status}`);
  }
  return res.json();
}

/** POST to a Lambda function URL (AWS_IAM auth) in any Region. */
export function postFunctionUrl<T>(url: string, body: unknown, what: string, timeoutMs = 10_000): Promise<T> {
  return signedPost('lambda', regionFromFunctionUrl(new URL(url).hostname), url, body, what, timeoutMs) as Promise<T>;
}

/** A GraphQL request to our AppSync API with IAM auth. Throws OpenPartyRejected on GraphQL errors. */
export async function appsyncGraphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const url = process.env.GRAPHQL_URL;
  if (!url) throw new Error('Missing environment variable GRAPHQL_URL');
  const out = (await signedPost('appsync', process.env.AWS_REGION ?? 'us-east-1', url, { query, variables }, 'appsync', 10_000)) as {
    data?: T;
    errors?: { errorType?: string }[];
  };
  if (out.errors?.length) {
    // Error types only: messages can echo input.
    console.error(JSON.stringify({ event: 'graphql_errors', types: out.errors.map((e) => e.errorType ?? 'Unknown') }));
    throw new RevealError('OpenPartyRejected', `AppSync returned ${out.errors.length} error(s)`);
  }
  if (!out.data) throw new RevealError('UpstreamError', 'AppSync returned no data');
  return out.data;
}
