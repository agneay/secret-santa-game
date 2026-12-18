# ai/ — AI touches (account D)

**Owner:** Deeraj

One Lambda behind one function URL (`AWS_IAM` auth) that serves both routes in
[contract §3](../docs/integration-contracts.md#3-ai-api--owner-deeraj--used-by-giftideas-and-myvoiceline-resolvers).
Agneay's backend calls `${aiBaseUrl}/ideas` and `${aiBaseUrl}/voice`.

| Route | What it does |
| --- | --- |
| `POST /ideas` | Bedrock (Amazon Nova Micro, max 400 output tokens): at most 5 ideas, each within budget. Output is validated; one retry, then (if enabled) one Gemini call, then a curated list. Good answers are cached in S3 for 24 hours. |
| `POST /voice` | Polly (standard voice) → MP3 in a private S3 bucket under `voice/<group>/<player>/<text hash>.mp3`. Repeat calls reuse the clip and return a fresh presigned link that lasts 1 hour. |

Tooling matches `backend/`: CDK in TypeScript, Node.js 22 on Arm. Region: **ap-southeast-2**, the only Region account D allows (taken from your profile; override with `-c region=`).
Tags: `project=secret-santa`, `owner=deeraj`.

## Commands

Run from `ai/`, signed in to account D (`aws login --profile <your profile>`, then `$env:AWS_PROFILE="<your profile>"`).

```powershell
npm install
npm test
npm run build
npx cdk bootstrap                                     # once per account
npx cdk deploy -c mock=true -c callerAccountId=<A>    # day 1-2: mock answers
npx cdk deploy -c callerRoleArns=<GiftIdeasRoleArn>,<VoiceLineRoleArn>,<RevealRoleArn>
npm run smoke -- <AiBaseUrl>                          # signed calls work, unsigned gets 403
```

## Context values

| Key | Meaning |
| --- | --- |
| `stage` | `sandbox` (default; bucket deleted on destroy) or `demo` (bucket kept) |
| `mock` | `true`: contract-shaped answers, no Bedrock or Polly |
| `modelId` | Default `amazon.nova-micro-v1:0` |
| `voiceId` | Default `Matthew` (standard engine) |
| `corsOrigins` | Browser origins allowed to GET voice clips (S3 CORS), comma-separated. Default: the WebGL build on CloudFront |
| `callerRoleArns` | Account A roles allowed to call, comma-separated. Preferred |
| `callerAccountId` | Account A's ID; used only while no role ARNs are set |
| `geminiFallback` | `true`: when Bedrock fails, try Google's Gemini API before the curated list. Creates a secret for the key. Default `false` |
| `geminiModel` | Default `gemini-3.5-flash-lite` |

## Gemini fallback (while Bedrock is blocked)

Bedrock is blocked at account level in this project and in account A (models show
`NOT_AUTHORIZED`, on-demand quotas are 0, Converse returns "Operation not allowed"). Only AWS
Support can lift that. Until then, `/ideas` can fall back to Google's Gemini API. The order is
Bedrock (2 tries) → Gemini (1 try, 8 s timeout) → curated list, and Gemini answers go through the
same budget check and 24-hour cache as Bedrock's. Once AWS unblocks Bedrock, it takes over by
itself; turn the flag off later to delete the secret.

1. Create an API key in Google AI Studio (aistudio.google.com) with a Google account.
2. Deploy with the flag:
   ```powershell
   npx cdk deploy -c geminiFallback=true -c callerRoleArns=<GiftIdeasRoleArn>,<VoiceLineRoleArn>,<RevealRoleArn>
   ```
3. Put the key in the secret named by the `GeminiSecretName` output. Use the Secrets Manager
   console (Retrieve secret value → Edit → paste as plaintext), so the key never lands in
   shell history or Git. Until you do, Gemini calls fail and `/ideas` returns the curated list.
4. Check the logs for `{"event":"ideas_source","source":"gemini"}`.

**Privacy:** on Gemini's free tier, Google may use prompts and responses to improve its products,
and human reviewers may read them. Here the prompt is a player's wishlist and the budget (no names
or IDs). The paid tier doesn't use them for training. Tell the team which tier you use.

Secrets Manager costs about USD 0.40 a month for the one secret, plus Gemini usage if you're on
the paid tier.

## Hand-over

Stack outputs `AiBaseUrl` and `AiAccountId` go to Agneay as the backend context values
`aiBaseUrl` and `aiAccountId`.
