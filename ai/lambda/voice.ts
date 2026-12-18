import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { santaSsml, voiceKey, VoiceRequest } from './shared';

const polly = new PollyClient({});
const s3 = new S3Client({});
const LINK_SECONDS = 60 * 60; // contract: about an hour

export async function getVoice(r: VoiceRequest): Promise<{ url: string; expiresAt: string }> {
  const Bucket = process.env.BUCKET!;
  const Key = voiceKey(r);

  if (!(await exists(Bucket, Key))) {
    const speech = await polly.send(
      new SynthesizeSpeechCommand({
        Text: santaSsml(r.text),
        TextType: 'ssml',
        OutputFormat: 'mp3',
        VoiceId: process.env.VOICE_ID as never,
        Engine: 'standard',
      }),
    );
    const audio = await speech.AudioStream?.transformToByteArray();
    if (!audio?.length) throw new Error('Polly returned no audio');
    await s3.send(new PutObjectCommand({ Bucket, Key, Body: audio, ContentType: 'audio/mpeg' }));
    console.log(JSON.stringify({ event: 'voice_synthesized', chars: r.text.length })); // never log the text: it names the receiver
  }

  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: LINK_SECONDS });
  return { url, expiresAt: new Date(Date.now() + LINK_SECONDS * 1000).toISOString() };
}

async function exists(Bucket: string, Key: string): Promise<boolean> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket, Key }));
    return true;
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return false;
    throw err;
  }
}
