/**
 * AppSync resolver for registerPushToken(token): Boolean! (proposed contract change).
 * Registers the caller's Android device with SNS and remembers it under their own user ID,
 * taken from their sign-in token, never from an argument.
 */
import { CreatePlatformEndpointCommand, SetEndpointAttributesCommand } from '@aws-sdk/client-sns';
import { PutCommand } from '@aws-sdk/lib-dynamodb';
import type { AppSyncResolverEvent } from 'aws-lambda';
import { callerId, ddb, GameError } from '../../lambda/shared/data';
import { platformAppArn, sns } from './shared/platform-app';
import { requireToken, tokenKey } from './shared/push';

export const handler = async (event: AppSyncResolverEvent<{ token?: unknown }>): Promise<boolean> => {
  const userId = callerId(event);
  let token: string;
  try {
    token = requireToken(event.arguments?.token);
  } catch {
    throw new GameError('That push token looks invalid', 'ValidationError');
  }

  const appArn = await platformAppArn();
  if (!appArn) return false; // push isn't set up yet; the game falls back to in-game alerts

  // Same token, same (empty) attributes: SNS returns the existing endpoint instead of a new one.
  const { EndpointArn } = await sns.send(new CreatePlatformEndpointCommand({ PlatformApplicationArn: appArn, Token: token }));
  // FCM may have disabled it earlier (app reinstalled, token refreshed); a fresh registration re-enables it.
  await sns.send(new SetEndpointAttributesCommand({ EndpointArn, Attributes: { Enabled: 'true', Token: token } }));

  await ddb.send(
    new PutCommand({
      TableName: process.env.PUSH_ENDPOINTS_TABLE,
      Item: { userId, deviceKey: tokenKey(token), endpointArn: EndpointArn, platform: 'ANDROID', updatedAt: new Date().toISOString() },
    }),
  );
  console.log(JSON.stringify({ event: 'push_registered' }));
  return true;
};
