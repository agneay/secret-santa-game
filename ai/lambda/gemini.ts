/**
 * Fallback for POST /ideas while Bedrock is blocked in this project: Google's Gemini API.
 * Used only when GEMINI_SECRET_ARN is set and Bedrock has failed. The API key lives in
 * Secrets Manager and is read at runtime; it is never logged or returned.
 */
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';

const GEMINI_HOST = 'https://generativelanguage.googleapis.com';
const MODEL_RE = /^[a-z0-9.-]{1,64}$/;
export const GEMINI_TIMEOUT_MS = 8000;

export interface GeminiRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** Builds the generateContent call. Pure, so it unit-tests without a network. */
export function buildGeminiRequest(model: string, apiKey: string, prompt: { system: string; user: string }): GeminiRequest {
  if (!MODEL_RE.test(model)) throw new Error('Invalid Gemini model name');
  return {
    url: `${GEMINI_HOST}/v1beta/models/${model}:generateContent`,
    // Key in a header, not the query string, so it can't end up in URL logs.
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
      // Room for the model's own reasoning tokens as well as the short JSON answer.
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 1024 },
    }),
  };
}

/** Joins the text parts of the first candidate; '' when the response has none (blocked, empty). */
export function geminiText(response: unknown): string {
  const parts = (response as { candidates?: { content?: { parts?: { text?: unknown }[] } }[] })?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
}

const secrets = new SecretsManagerClient({});
let cachedKey: { arn: string; value: string; at: number } | undefined;
const KEY_TTL_MS = 5 * 60 * 1000; // pick up a rotated key within 5 minutes

async function apiKey(arn: string): Promise<string> {
  if (cachedKey && cachedKey.arn === arn && Date.now() - cachedKey.at < KEY_TTL_MS) return cachedKey.value;
  const out = await secrets.send(new GetSecretValueCommand({ SecretId: arn }));
  const value = (out.SecretString ?? '').trim();
  if (!value) throw new Error('Gemini API key secret is empty');
  cachedKey = { arn, value, at: Date.now() };
  return value;
}

export async function askGemini(prompt: { system: string; user: string }, fetchFn: typeof fetch = fetch): Promise<string> {
  const arn = process.env.GEMINI_SECRET_ARN;
  if (!arn) throw new Error('Gemini fallback is not configured');
  const req = buildGeminiRequest(process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite', await apiKey(arn), prompt);
  const res = await fetchFn(req.url, {
    method: 'POST',
    headers: req.headers,
    body: req.body,
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
  });
  if (!res.ok) {
    const err = new Error(`Gemini returned HTTP ${res.status}`);
    err.name = `GeminiHttp${res.status}`;
    throw err;
  }
  return geminiText(await res.json());
}
