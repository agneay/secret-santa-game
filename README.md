# Secret Santa: The Game

**A Secret Santa gift exchange turned into a multiplayer game for friends who live far apart.**
Create a group, write a private wishlist, let the game draw a fair and sealed gift chain, find
out together at kickoff as Santa announces your match out loud, then race your friends in a
live unwrapping party to unlock more of your giftee's wishes.

Built for **WeMakeDevs × AWS Winter Hacks 2026** on four AWS accounts in three Regions, all in AWS CDK.

| | |
|---|---|
| ▶ **Play it** | **https://dyzj6phj0agr1.cloudfront.net** (desktop Chrome or Edge, sound on) |
| 🧑‍⚖️ **Judges' guide** | [JUDGES.md](JUDGES.md): try the whole game in 5 minutes |
| 📐 **Architecture** | [docs/architecture.md](docs/architecture.md) |

## 🎬 Demo video (3 min)

<!-- YOUTUBE: replace YOUTUBE_URL below with the video's link -->
<a href="YOUTUBE_URL" title="Watch the 3-minute demo on YouTube">
  <img src="docs/images/demo-video-thumbnail.jpg" alt="Watch the 3-minute demo of Secret Santa: The Game" width="100%">
</a>

## 📐 Architecture

![Architecture: four AWS accounts in three Regions, connected by IAM-signed calls](docs/images/secret_santa_unity_game_aws.png)

Four AWS accounts in three Regions, one per teammate, talking only through IAM-signed (SigV4)
calls. Every resource is AWS CDK code. [Full details](docs/architecture.md)

---

## The idea, from first principles

**What is Secret Santa?** Everyone in a group is secretly assigned one other person to buy a
gift for. You know who *you* give to, but not who gives to *you*. The fun comes from three things:

1. **Secrecy.** Nobody should know the full list of pairs, not even the organiser.
2. **Fairness.** Nobody draws themselves, and pairs the group rules out (a couple, say) never happen.
3. **A shared moment.** Everyone finds out at the same time, together.

**Why it breaks for remote groups.** In one room you draw names from a hat. When friends live in
four cities, it turns into a group chat and a spreadsheet:

- Someone has to run the draw, so **that person sees every pair**. The secret is gone.
- Hand-made draws get **self-matches and forbidden pairs**, and redoing them leaks information.
- When someone **drops out** late, the whole draw is redone and everyone's match changes.
- Wishlists get posted in the chat, so **everyone sees everyone's wishes**.
- The "reveal" is a pile of DMs. **There is no shared moment.**

**What a game can do instead.** A server can be the hat: it draws, keeps the pairs secret from
every human, and only ever tells each player their own match. A server clock can make the reveal
happen on every screen at once. And a game can turn "finding out what your giftee wants" into
something you play for.

That is Secret Santa: The Game. It's for friends, families and remote teams who want the gift
exchange to feel like a party again, even when they can't be in the same room.

## How it plays

1. **Create or join a group.** The organiser sets a name and a gift budget and shares the invite ID.
   Friends join from anywhere; every lobby updates live.
2. **Write a private wishlist** of at least 3 different wishes. Only your Secret Santa will ever see
   it, and only after kickoff.
3. **The draw.** The organiser presses *Draw names*. The server builds one gift chain with no
   self-matches and no off-limits pairs. Nobody sees the result yet, not even the organiser.
4. **Kickoff.** At kickoff time every player's screen switches to the reveal by itself. You open
   your envelope and **Santa announces your match out loud**: "Ho! Ho! Ho!… You drew… Chetan!"
5. **Race for hints.** Your envelope shows **1** of your giftee's wishes. Play the live unwrapping
   race to unlock **one more**; be the **fastest unwrapper** to unlock **the whole list**.
6. **Gift ideas.** Turn the wishes you've unlocked into gift ideas that fit the group's budget.
7. **Live party.** Everyone taps to unwrap a present at the same time. Scores, badges and the
   leaderboard update live.

If someone drops out after the draw, the server **re-links only the broken part of the chain**,
and only the givers whose match changed are told.

## What we're proud of

| | How it works |
|---|---|
| **A fair, sealed draw** | A Lambda builds a single gift chain using a secure random number generator, with no self-matches or off-limits pairs. AppSync auth rules mean you can read only *your own* assignment; the full pairing table never leaves the server. |
| **Kickoff on time, by itself** | EventBridge Scheduler checks every minute and starts a Step Functions workflow when a group's kickoff arrives. Each run has a unique name, so a kickoff can never run twice. |
| **Santa's voice** | Amazon Polly with SSML, recorded for every player in parallel at kickoff and cached in S3, so the reveal plays instantly. |
| **A real-time party with no servers** | API Gateway WebSockets + Lambda in a separate account and Region. The server keeps the clock and the score, so nobody can cheat by sending fake taps. One-time signed tickets get each player in. |
| **Gift ideas within budget** | Built for Amazon Bedrock, with an automatic fallback to Google Gemini and then a curated list, so a player never sees an error. Every idea fits the budget, and the AI never receives player names. |
| **Secure by design** | Four AWS accounts talk only through IAM-signed (SigV4) calls to Lambda function URLs. No shared keys anywhere; the one third-party API key lives in Secrets Manager. |
| **Everything is code** | Every resource in all four accounts is AWS CDK (TypeScript). Nothing was created by clicking in the console. |
| **Tested** | 166 automated tests across the backend, kickoff workflow, party and AI, including a 12-player load test of the party. Plus live end-to-end runs with real players. |

## How we used AWS

We split the game across **four AWS accounts in three Regions, one per teammate**. Each person
owned their slice end to end, and the slices talk to each other only through IAM-signed calls.

| Account | Region | Owner | What runs there |
|---|---|---|---|
| **A: host backend** | us-east-1 (N. Virginia) | Agneay | Amazon Cognito, AWS AppSync (GraphQL + subscriptions), Amazon DynamoDB, AWS Lambda (draw, dropout repair, gift ideas, race-for-hints), Amazon EventBridge Scheduler + AWS Step Functions (kickoff workflow), Amazon Data Firehose → Amazon S3 → AWS Glue → Amazon Athena (telemetry), AWS Secrets Manager, Amazon CloudWatch + Amazon SNS (alarms) |
| **B: game delivery** | us-east-1 (N. Virginia) | Chetan | Amazon S3 + Amazon CloudFront serving the Unity WebGL build, AWS WAF in front |
| **C: live party** | ap-south-1 (Mumbai) | Prasanna | Amazon API Gateway WebSocket API, AWS Lambda, AWS Step Functions (round timer), Amazon DynamoDB with TTL (parties, scores, badges, leaderboard), Lambda function URLs with `AWS_IAM` auth |
| **D: AI and voice** | ap-southeast-2 (Sydney) | Deeraj | Amazon Polly + Amazon S3 cache, Amazon Bedrock (gift ideas, with a Gemini fallback), Lambda function URLs with `AWS_IAM` auth |

**AWS open source we used:** AWS CDK (TypeScript) for all infrastructure, and the AWS SDK for
JavaScript v3 in every Lambda, including its SigV4 signer for the cross-account calls.

**What happens at kickoff, step by step:**

```
EventBridge Scheduler (every minute, account A)
  └─▶ Step Functions: kickoff workflow (account A)
        ├─▶ Polly voice line for every player, in parallel ──▶ account D (SigV4)
        ├─▶ open a party room, one ticket per player ───────▶ account C (SigV4)
        └─▶ AppSync mutation: kickoff is live
              └─▶ every player's Unity client gets the subscription event and opens the reveal
```

## The team, and who did what

| Person | Role | Built |
|---|---|---|
| **Prasanna** ([@GuruPrasannaaManikandan](https://github.com/GuruPrasannaaManikandan)) | **Team leader** · live reveal party (account C) | The real-time unwrapping race on serverless WebSockets: the WebSocket API with a token authorizer and one-time tickets, Lambda routes for start and tap, server-side scoring, a Step Functions round timer, DynamoDB tables for parties, scores, badges and the leaderboard, and the IAM-protected Party and Leaderboard APIs. Load-tested the party with 12 players. |
| **Agneay B Nair** ([@agneay](https://github.com/agneay)) | Core backend and integration lead (account A) | The architecture and the cross-team contracts. Cognito, the AppSync GraphQL API and its auth rules, DynamoDB tables, the draw and dropout-repair Lambdas, the cross-account SigV4 calls, the race-for-hints rules, telemetry and alarms. Ran deploys and live end-to-end tests, reviewed and merged pull requests, and made the demo video. |
| **Chetan Kumar G** ([@Chetan-Kumar-G](https://github.com/Chetan-Kumar-G)) | Unity client and game delivery (account B) | The Unity game and its WebGL build: every screen from sign-in to leaderboard, the AppSync GraphQL client with live subscriptions, Cognito sign-in and SigV4 signing in C#, avatars, effects, music and the art pass, and the race-for-hints reveal UI. Hosts the game on S3 + CloudFront with WAF. |
| **Deeraj** ([@CSDeeraj](https://github.com/CSDeeraj)) | AI, voice and kickoff night (account D, plus the workflow in A) | The AI API: Polly voice lines for Santa cached in S3, and budget-aware gift ideas built for Bedrock with the Gemini and curated fallbacks. The kickoff workflow with EventBridge Scheduler and Step Functions. The demo script and slides. |

Every change went through a pull request reviewed by a teammate. Each person worked only in their
own folder and their own AWS account, building against frozen contracts in
[docs/integration-contracts.md](docs/integration-contracts.md).

## Repo layout

```
secret-santa-game/
├── backend/       Account A: AppSync API, Cognito, DynamoDB, draw and repair Lambdas, telemetry (Agneay)
│   └── reveal/    Account A: kickoff schedule and Step Functions workflow (Deeraj)
├── unity/         The Unity game, plus CDK for S3 + CloudFront + WAF hosting in account B (Chetan)
├── party/         Account C: WebSocket party, Party API, leaderboard (Prasanna)
├── ai/            Account D: gift ideas and voice lines (Deeraj)
└── docs/          Architecture, contracts, runbook, demo script
```

Each folder has its own README with setup, deploy and test commands.

## Run it yourself

The fastest way is to **play the live build** and follow [JUDGES.md](JUDGES.md).

Each slice is a CDK app you install, test and deploy from its own folder:

```bash
# in backend/, party/, ai/ or unity/infra/
npm install
npm test             # run that slice's tests
npx cdk bootstrap    # once per account and Region
```

Deploying needs each slice's context flags (the other accounts' IDs and URLs), and the
slices must go out in order so the cross-account permissions line up. The exact commands,
the order and the post-deploy checks are in [docs/demo-runbook.md](docs/demo-runbook.md) and
each folder's README. To open the game in the Unity editor, see
[unity/README.md](unity/README.md); it runs on mock data with no AWS at all.

## Honest limits

- **Bedrock access is still pending** on our new AWS account. The gift-ideas API is built for
  Bedrock and switches to it with no code change; until then it uses Google Gemini (free tier),
  then a curated list.
- **Kickoff can start up to about a minute late**, because the scheduler checks once a minute.
- **Mobile push** (Android through SNS and Firebase) is built on a branch but not shipped;
  in-game alerts reach every player instead.
- **Desktop WebGL** is the supported platform for judging.
- The demo video's narration uses AI voices generated with Amazon Polly.

## Docs

| Doc | What's in it |
|---|---|
| [JUDGES.md](JUDGES.md) | Try the game in 5 minutes, and what to look for |
| [Architecture](docs/architecture.md) | Every AWS service, what it does and the numbered game flow |
| [Integration contracts](docs/integration-contracts.md) | GraphQL schema, Party API, AI API, cross-account auth |
| [Party architecture](docs/party-architecture.md) | The live party on serverless WebSockets: design, protocol, security, cost |
| [AWS accounts and budget](docs/aws-accounts-and-budget.md) | How the four accounts fit together, cost estimates, guardrails |
| [Team and ownership](docs/team-and-ownership.md) | Who owns what, and what each person hands over |
| [Demo runbook](docs/demo-runbook.md) | Deploy order and checks before a demo |
| [Risks and fallbacks](docs/risks.md) | What could go wrong and the plan B for each |
| [Development workflow](docs/dev-workflow.md) | Branches, pull requests, sandboxes, secrets |

## Ground rules we kept

1. **Contracts first.** Nobody built against another slice until its contract was frozen.
2. **Everything in code.** Every AWS resource comes from CDK code in this repo.
3. **No secrets in Git.** No access keys, tokens or `.env` files, ever.
4. **Budget alarms on day 1** in every account.
5. **Nothing runs while idle.** No game servers, so there's nothing to scale down.

## Built with AI tools

We used **Claude Code** (Anthropic) to help write, test and review code and docs, and **Amazon
Polly** generative voices for the demo video's narration.
