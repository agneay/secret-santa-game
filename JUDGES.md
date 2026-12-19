# For judges: Secret Santa: The Game

A Secret Santa gift exchange turned into a multiplayer game. Friends in different cities join a
group, share private wishlists, let the game draw names, find out together at a set "kickoff"
time with Santa announcing their match, then race each other in a live unwrapping party.

## Live link

**Play it here: https://dyzj6phj0agr1.cloudfront.net** (desktop Chrome or Edge, sound on)
**Demo video:** _link added at submission_

## Try it in 5 minutes

A draw needs 3 players, so use **Judge 1, Judge 2 and Judge 3** in three separate browser
windows (use a different Chrome profile, or a normal window plus two Incognito/Guest windows, so
each stays signed in on its own).

1. **Sign in** as Judge 1, Judge 2 and Judge 3, one per window. The emails and passwords are in
   our **submission form**; we never publish them in this repo. The accounts are ready to use, with
   no email code needed.
2. **Create a group** (any name, a budget) as Judge 1. Copy the group ID.
3. **Join a group** with that ID as Judge 2 and Judge 3.
4. Everyone writes a **wishlist** and presses **Save wishlist**. Only your Secret Santa will see
   it, and only after the kickoff.
5. Judge 1 (the organiser) presses **Draw names**, then **Reveal in 1m**.
6. Wait about a minute. Every window switches to the kickoff by itself. **Open your envelope** to
   hear Santa announce who you drew.
7. See your giftee's wishlist and press **Get gift ideas for {name}**.
8. **Join live party**, press **Start round** and tap the present as fast as you can. Check the
   **Leaderboard** afterwards.

## What to look for

| Feature | How it works |
|---|---|
| A fair, private draw | One gift chain with no self-matches or off-limits pairs. The full pairing table never leaves the server; you can only read your own match. |
| Kickoff on time, by itself | EventBridge Scheduler checks every minute and starts a Step Functions workflow when a group's kickoff arrives. It can never run twice for the same time. |
| Santa's voice | Amazon Polly with SSML ("Ho! Ho! Ho!… You drew… NAME!"), pre-recorded for every player in parallel and cached in S3. |
| Gift ideas within budget | Built for Amazon Bedrock. Bedrock access is still pending on our new account, so it falls back to Google Gemini, then to curated ideas. Every idea fits the group budget. |
| Live party | API Gateway WebSockets in a separate account and region, with signed one-time tickets. |
| Secure by design | Four AWS accounts in three regions talk only through IAM-signed calls (SigV4). No shared keys; secrets live in Secrets Manager. Everything is CDK code. |

![Architecture](docs/images/secret_santa_unity_game_aws.png)

## Built on AWS

| Account | Region | What runs there |
|---|---|---|
| A: host | us-east-1 | Cognito, AppSync (GraphQL), DynamoDB, draw Lambdas, reveal workflow (EventBridge Scheduler, Step Functions) |
| B: game delivery | us-east-1 | S3 + CloudFront (+ WAF) serving the Unity WebGL build |
| C: party | ap-south-1 | API Gateway WebSockets, Lambda, DynamoDB, leaderboard |
| D: AI | ap-southeast-2 | Lambda function URL (IAM auth), Polly, S3 cache, Bedrock (Gemini fallback) |

## Known limits (honest list)

- **Bedrock:** blocked at account level on our new account while the support request is open.
  The Gemini fallback is used meanwhile, on its free tier (15 requests a minute).
- **Mobile push** (Android through SNS and Firebase) is built on a branch but not shipped; in-game
  alerts cover every player.
- WebGL on desktop is the supported platform for judging.

## Where things are in the code

| Folder | What | Owner |
|---|---|---|
| `backend/` | AppSync API, data, draw and dropout repair | Agneay |
| `backend/reveal/` | Kickoff schedule and reveal workflow | Deeraj |
| `unity/` | The Unity game and WebGL delivery | Chetan |
| `party/` | Live party and leaderboard | Prasanna |
| `ai/` | Gift ideas and voice lines | Deeraj |
| `docs/` | Architecture, contracts, runbook, demo script | Everyone |
