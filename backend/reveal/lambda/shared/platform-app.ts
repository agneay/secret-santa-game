/**
 * The SNS platform application for Firebase (FCM HTTP v1). CloudFormation can't create one,
 * and the Firebase key is pasted into Secrets Manager after deploy, so it's created on first use
 * from the secret and found by name afterwards. Returns undefined while the key isn't set,
 * so push quietly skips until then.
 */
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { CreatePlatformApplicationCommand, ListPlatformApplicationsCommand, SNSClient } from '@aws-sdk/client-sns';
import { isServiceAccountJson } from './push';

export const sns = new SNSClient({});
const secrets = new SecretsManagerClient({});
let cached: string | undefined;

export async function platformAppArn(): Promise<string | undefined> {
  if (cached) return cached;
  const name = process.env.PUSH_APP_NAME!;

  let NextToken: string | undefined;
  do {
    const out = await sns.send(new ListPlatformApplicationsCommand({ NextToken }));
    const hit = out.PlatformApplications?.find((a) => a.PlatformApplicationArn?.endsWith(`:app/GCM/${name}`));
    if (hit?.PlatformApplicationArn) return (cached = hit.PlatformApplicationArn);
    NextToken = out.NextToken;
  } while (NextToken);

  const secret = (await secrets.send(new GetSecretValueCommand({ SecretId: process.env.FCM_SECRET_ARN }))).SecretString;
  if (!isServiceAccountJson(secret)) {
    console.warn(JSON.stringify({ event: 'push_not_configured' })); // the key itself is never logged
    return undefined;
  }
  const out = await sns.send(
    new CreatePlatformApplicationCommand({ Name: name, Platform: 'GCM', Attributes: { PlatformCredential: secret! } }),
  );
  console.log(JSON.stringify({ event: 'push_platform_app_created' }));
  return (cached = out.PlatformApplicationArn);
}
