# ai/ — AI touches (account D)

**Owner:** Deeraj

One Lambda behind one function URL (`AWS_IAM` auth) that serves both routes in
[contract §3](../docs/integration-contracts.md#3-ai-api--owner-deeraj--used-by-giftideas-and-myvoiceline-resolvers).
Agneay's backend calls `${aiBaseUrl}/ideas` and `${aiBaseUrl}/voice`.

| Route | What it does |
| --- | --- |
| `POST /ideas` | Bedrock (Amazon Nova Micro, max 400 output tokens): at most 5 ideas, each within budget. Output is validated; one retry, then a curated list. Good answers are cached in S3 for 24 hours. |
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
| `callerRoleArns` | Account A roles allowed to call, comma-separated. Preferred |
| `callerAccountId` | Account A's ID; used only while no role ARNs are set |

## Hand-over

Stack outputs `AiBaseUrl` and `AiAccountId` go to Agneay as the backend context values
`aiBaseUrl` and `aiAccountId`.
