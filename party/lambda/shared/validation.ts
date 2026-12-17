export const ID_RE = /^[A-Za-z0-9:_-]{1,64}$/;
export const MAX_WS_PAYLOAD_BYTES = 1024; // 1 KB message check per docs/party-architecture.md

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function validateId(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !ID_RE.test(value)) {
    throw new ValidationError(`${fieldName} is missing or has invalid characters`);
  }
  return value;
}

export function isExpiredEpoch(expiresAt: unknown, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= nowSeconds;
}

export interface EchoRequestPayload {
  action: 'echo';
  message?: unknown;
}

export function parseEchoPayload(rawBody: string | null | undefined): EchoRequestPayload {
  if (typeof rawBody !== 'string' || !rawBody.trim()) {
    throw new ValidationError('Message body must be non-empty JSON');
  }
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_WS_PAYLOAD_BYTES) {
    throw new ValidationError(`Message exceeds ${MAX_WS_PAYLOAD_BYTES} bytes`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new ValidationError('Message body must be valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError('Message body must be a JSON object');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.action !== 'echo') {
    throw new ValidationError('Unsupported action; expected "echo"');
  }
  return { action: 'echo', message: obj.message };
}
