/**
 * AI API (account D). One function URL with AWS_IAM auth; routes on the path:
 *   POST /ideas  {wishlist, budget, currency}  -> {ideas: string[]}
 *   POST /voice  {groupId, playerId, text}     -> {url, expiresAt}
 * With MOCK=true it returns contract-shaped answers without calling Bedrock or Polly.
 */
import type { APIGatewayProxyResultV2, LambdaFunctionURLEvent } from 'aws-lambda';
import { getIdeas } from './ideas';
import { BadRequest, curatedIdeas, parseIdeasRequest, parseVoiceRequest } from './shared';
import { getVoice } from './voice';

const json = (statusCode: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const handler = async (event: LambdaFunctionURLEvent): Promise<APIGatewayProxyResultV2> => {
  const route = `${event.requestContext.http.method} ${event.rawPath.replace(/\/{2,}/g, '/').replace(/\/+$/, '')}`;
  const mock = process.env.MOCK === 'true';
  try {
    const raw = event.body ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body) : '';
    let body: unknown;
    try {
      body = raw ? JSON.parse(raw) : {};
    } catch {
      throw new BadRequest('Body must be valid JSON');
    }

    switch (route) {
      case 'POST /ideas': {
        const req = parseIdeasRequest(body);
        return json(200, mock ? { ideas: curatedIdeas(req).map((i) => `[mock] ${i}`) } : await getIdeas(req));
      }
      case 'POST /voice': {
        const req = parseVoiceRequest(body);
        if (mock) {
          return json(200, {
            url: 'https://example.com/mock/voice-line.mp3',
            expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          });
        }
        return json(200, await getVoice(req));
      }
      default:
        return json(404, { error: 'Not found. Use POST /ideas or POST /voice' });
    }
  } catch (err) {
    if (err instanceof BadRequest) return json(400, { error: err.message });
    console.error(JSON.stringify({ event: 'ai_api_error', route, error: (err as Error).name }));
    return json(502, { error: 'Upstream AI service failed' });
  }
};
