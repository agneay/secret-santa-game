import { BedrockRuntimeClient, ConverseCommand } from '@aws-sdk/client-bedrock-runtime';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { askGemini } from './gemini';
import { curatedIdeas, ideasCacheKey, ideasPrompt, IdeasRequest, parseModelIdeas, topUpIdeas } from './shared';

const bedrock = new BedrockRuntimeClient({});
const s3 = new S3Client({});
const DAY_MS = 24 * 60 * 60 * 1000;

export async function getIdeas(r: IdeasRequest): Promise<{ ideas: string[] }> {
  if (r.wishlist.length === 0) return { ideas: curatedIdeas(r) };

  const Bucket = process.env.BUCKET!;
  const Key = ideasCacheKey(r);
  const cached = await readCache(Bucket, Key);
  if (cached) return { ideas: cached };

  let ideas: string[] | null = null;
  for (let attempt = 1; attempt <= 2 && !ideas; attempt++) {
    try {
      ideas = parseModelIdeas(await askModel(r), r);
      if (!ideas) console.warn(JSON.stringify({ event: 'ideas_invalid_output', attempt }));
    } catch (err) {
      console.error(JSON.stringify({ event: 'ideas_bedrock_error', attempt, error: (err as Error).name }));
    }
  }
  if (!ideas && process.env.GEMINI_SECRET_ARN) {
    // Bedrock is blocked in this project for now (account-level), so try Gemini once.
    try {
      ideas = parseModelIdeas(await askGemini(ideasPrompt(r)), r);
      if (!ideas) console.warn(JSON.stringify({ event: 'ideas_gemini_invalid_output' }));
      else console.log(JSON.stringify({ event: 'ideas_source', source: 'gemini' }));
    } catch (err) {
      console.error(JSON.stringify({ event: 'ideas_gemini_error', error: (err as Error).name }));
    }
  }
  if (!ideas) return { ideas: curatedIdeas(r) }; // don't cache the fallback, so the next call tries the models again
  ideas = topUpIdeas(ideas, r); // a model answer with only 1 or 2 in-budget ideas looks thin

  await s3.send(new PutObjectCommand({ Bucket, Key, Body: JSON.stringify(ideas), ContentType: 'application/json' }));
  return { ideas };
}

async function askModel(r: IdeasRequest): Promise<string> {
  const { system, user } = ideasPrompt(r);
  const out = await bedrock.send(
    new ConverseCommand({
      modelId: process.env.MODEL_ID,
      system: [{ text: system }],
      messages: [{ role: 'user', content: [{ text: user }] }],
      inferenceConfig: { maxTokens: 400, temperature: 0.5 },
    }),
  );
  return out.output?.message?.content?.map((c) => c.text ?? '').join('') ?? '';
}

async function readCache(Bucket: string, Key: string): Promise<string[] | null> {
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket, Key }));
    if (!obj.LastModified || Date.now() - obj.LastModified.getTime() > DAY_MS) return null;
    const ideas = JSON.parse((await obj.Body?.transformToString()) ?? 'null');
    return Array.isArray(ideas) && ideas.length ? ideas : null;
  } catch {
    return null; // NoSuchKey or unreadable: treat as a miss
  }
}
