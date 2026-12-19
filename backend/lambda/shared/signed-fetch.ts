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

/**
 * GET from a Lambda function URL (AuthType AWS_IAM) in another account, signed like
 * signedPostJson. Returns the HTTP status with the body so the caller picks the error to show.
 * Never logs the query string: it can carry IDs and cursors.
 */
export async function signedGetJson<T>(url: string, timeoutMs = 8000): Promise<{ status: number; body: T | undefined }> {
  const target = new URL(url);
  const signed = await signerFor(regionFromFunctionUrl(target.hostname)).sign({
    method: 'GET',
    protocol: target.protocol,
    hostname: target.hostname,
    path: target.pathname,
    query: Object.fromEntries(target.searchParams),
    headers: { host: target.hostname },
  });
  const { host: _host, ...headers } = signed.headers as Record<string, string>;
  void _host;

  const response = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(timeoutMs) });
  const body = response.ok ? ((await response.json()) as T) : undefined;
  return { status: response.status, body };
}

/**
 * Invokes a Lambda function in this account and Region (lambda:InvokeFunction, SigV4 with this
 * Lambda's role). A function error comes back as a GameError with the function's own message.
 */
export async function invokeFunctionJson<T>(functionName: string, payload: unknown, timeoutMs = 10000): Promise<T> {
  const region = process.env.AWS_REGION ?? 'us-east-1';
  const hostname = `lambda.${region}.amazonaws.com`;
  const path = `/2015-03-31/functions/${functionName}/invocations`;
  const body = JSON.stringify(payload);
  const signed = await signerFor(region).sign({
    method: 'POST',
    protocol: 'https:',
    hostname,
    path,
    headers: { host: hostname, 'content-type': 'application/json' },
    body,
  });
  const { host: _host, ...headers } = signed.headers as Record<string, string>;
  void _host;

  const response = await fetch(`https://${hostname}${path}`, { method: 'POST', headers, body, signal: AbortSignal.timeout(timeoutMs) });
  const text = await response.text();
  if (!response.ok) {
    console.error(JSON.stringify({ event: 'invoke_error', status: response.status }));
    throw new GameError('Something went wrong. Try again in a moment.', 'UpstreamError');
  }
  const result = text ? JSON.parse(text) : null;
  if (response.headers.get('x-amz-function-error')) {
    const e = result as { errorType?: string; errorMessage?: string } | null;
    throw new GameError(e?.errorMessage ?? 'Something went wrong.', e?.errorType ?? 'UpstreamError');
  }
  return result as T;
}
