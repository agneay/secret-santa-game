import { describe, expect, it, vi } from 'vitest';

vi.mock('@aws-sdk/client-secrets-manager', () => ({
  SecretsManagerClient: class {
    send = vi.fn(async () => ({ SecretString: ' test-key \n' }));
  },
  GetSecretValueCommand: class {
    constructor(public input: unknown) {}
  },
}));

import { askGemini, buildGeminiRequest, geminiText } from '../lambda/gemini';
import { ideasPrompt, parseModelIdeas } from '../lambda/shared';

const req = { wishlist: ['books', 'filter coffee'], budget: 1000, currency: 'INR' };

describe('buildGeminiRequest', () => {
  const r = buildGeminiRequest('gemini-3.5-flash-lite', 'k-123', ideasPrompt(req));

  it('calls generateContent with the key in a header, not the URL', () => {
    expect(r.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(r.url).not.toContain('k-123');
    expect(r.headers['x-goog-api-key']).toBe('k-123');
  });

  it('sends the same system prompt as Bedrock and asks for JSON', () => {
    const body = JSON.parse(r.body);
    expect(body.systemInstruction.parts[0].text).toBe(ideasPrompt(req).system);
    expect(body.contents[0].parts[0].text).toContain('filter coffee');
    expect(body.generationConfig.responseMimeType).toBe('application/json');
  });

  it('rejects a model name that could change the path', () => {
    expect(() => buildGeminiRequest('../x', 'k', ideasPrompt(req))).toThrow();
    expect(() => buildGeminiRequest('m:generateContent?x=', 'k', ideasPrompt(req))).toThrow();
  });
});

describe('geminiText', () => {
  it('joins the parts of the first candidate', () => {
    expect(geminiText({ candidates: [{ content: { parts: [{ text: '{"ideas":' }, { text: '[]}' }] } }] })).toBe('{"ideas":[]}');
  });
  it('returns empty text for blocked or odd responses', () => {
    expect(geminiText({ promptFeedback: { blockReason: 'SAFETY' } })).toBe('');
    expect(geminiText(null)).toBe('');
  });
});

describe('askGemini', () => {
  const ok = (text: string) =>
    vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }), { status: 200 }));

  it('reads the key from Secrets Manager and returns text the shared parser accepts', async () => {
    process.env.GEMINI_SECRET_ARN = 'arn:aws:secretsmanager:ap-southeast-2:123456789012:secret:gemini';
    const fetchFn = ok('{"ideas":[{"name":"Pour-over kit","price":800}]}');
    const text = await askGemini(ideasPrompt(req), fetchFn as unknown as typeof fetch);
    expect(parseModelIdeas(text, req)).toEqual(['Pour-over kit (about INR 800)']);
    const init = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
  });

  it('throws a named error on HTTP failure, without the key in it', async () => {
    const fetchFn = vi.fn(async () => new Response('{"error":{}}', { status: 429 }));
    const err = await askGemini(ideasPrompt(req), fetchFn as unknown as typeof fetch).catch((e: Error) => e);
    expect((err as Error).name).toBe('GeminiHttp429');
    expect(String((err as Error).message)).not.toContain('test-key');
  });

  it('refuses to run when the fallback is not configured', async () => {
    delete process.env.GEMINI_SECRET_ARN;
    await expect(askGemini(ideasPrompt(req), ok('{}') as unknown as typeof fetch)).rejects.toThrow('not configured');
  });
});
