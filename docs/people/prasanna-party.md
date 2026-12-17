# Prasanna: live reveal party

**AWS project:** C · **Folder:** `party/` · **Pairs with:** Chetan (Unity realtime module), Deeraj (reveal workflow)

The party runs on serverless WebSockets, not GameLift. GameLift isn't offered in the new AWS
experience and doesn't run in WebGL. Read [Party architecture](../party-architecture.md) first.

## You own

- The party's **API Gateway WebSocket API**: `$connect` (with a token authorizer),
  `$disconnect`, `start` and `tap` routes, each a Lambda
- The **unwrap minigame rules**, server-authoritative: the server keeps the clock and the score
- The **round timer**: a Step Functions state machine that waits until the round ends, then finalizes it
- The **Party API**: `POST /party` creates a party and one join token per player;
  `GET /leaderboard` reads results. Both are Lambda function URLs with `AWS_IAM` auth.
- The resource policy that lets project A's reveal-workflow role call them
- The party table and the leaderboard table (DynamoDB, on-demand, with TTL)
- A Unity package that joins a party and syncs the minigame, built with Chetan

## Tasks by phase

| Phase | Tasks | Done when |
| --- | --- | --- |
| Day 1 | Record your Region in the contracts; `cdk bootstrap` project C | Region recorded, bootstrap succeeds |
| Days 2–3 | WebSocket API with the token authorizer and an echo route; party table | A test script connects with a token and gets an echo; a bad token is refused |
| Week 1 | Party API and resource policy for project A | A SigV4 call from project A returns an `endpoint` and tokens; an unsigned call gets 403 |
| Week 2 | `start`, `tap`, round timer, finalize, leaderboard; Unity package with Chetan | Three browsers play a round and the leaderboard shows the results |
| Week 3 | Throttling, alarms, 12-player load test, demo dry run | 12 simulated players finish a round with no errors |

## Cost

No servers, so nothing to scale down. One 12-player round costs well under a cent, and the whole
hackathon should stay under $1. Set Budgets alerts at $10, $25 and $50 anyway.

---

## Prompt 0: kickoff (paste first)

```
You are helping me build the live "reveal party" for a hackathon project: "Secret Santa: The Game",
a multiplayer Unity game on AWS. Read README.md and everything in docs/ before doing anything,
especially docs/party-architecture.md, docs/integration-contracts.md (sections 1, 2 and 5) and
docs/people/prasanna-party.md.

My role: I own party/ and AWS project C. The party is an API Gateway WebSocket API with Lambda
route handlers, a Step Functions round timer and DynamoDB. No GameLift, no game servers.
Teammates: Agneay (backend/, project A, the host), Chetan (unity/), Deeraj (ai/ and the
reveal workflow, which calls my Party API). Don't edit their folders.

Constraints:
- Region <REGION> only (my project's selected Region). All resources come from CDK in
  TypeScript in party/. Tag them project=secret-santa, owner=prasanna.
- Follow docs/party-architecture.md exactly: protocol, data model, security rules.
- The Party API must match docs/integration-contracts.md section 2. Auth is AWS_IAM on Lambda
  function URLs, and only project A's role (<ACCOUNT_A_ROLE_ARN>) may call them.
- Never commit secrets. Never log join tokens or the WebSocket query string.

First, explain in under 200 words how API Gateway WebSocket APIs work (routes, connection IDs,
the @connections callback API, authorizers), then propose the folder structure and the order
of work. Don't write code until I approve.
```

## Prompt 1: WebSocket skeleton (days 2–3)

```
Build the WebSocket API skeleton in party/ with CDK: a "prod" stage, $connect with a Lambda
REQUEST authorizer that reads the party and token query parameters and checks a SHA-256 hash in
the party table, $disconnect, and an "echo" route that replies through @connections. Access logs
must not include the query string. Add a seed script that creates a test party with two tokens,
and a Node test client that connects and sends an echo.
Done when: a valid token connects and gets its echo, and a wrong token is refused at connect.
```

## Prompt 2: Party API (week 1)

```
Implement POST /party and GET /leaderboard as Lambda function URLs with AWS_IAM auth, matching
docs/integration-contracts.md section 2. POST /party creates a party for up to 12 players, or
returns the open one for the same groupId; it makes one 128-bit token per player, stores only
hashes, and returns {gameSessionId, endpoint, expiresAt, playerSessionIds}. Add a resource-based
policy that allows only <ACCOUNT_A_ROLE_ARN> (both lambda:InvokeFunctionUrl and
lambda:InvokeFunction). Include a SigV4 test script that signs for my Region.
Done when: the signed call works from project A, a repeat call returns the same party, and an
unsigned request gets 403.
```

## Prompt 3: unwrap minigame and leaderboard (week 2)

```
Implement the start and tap routes, the Step Functions round timer and the finalize step from
docs/party-architecture.md: 5-second countdown, 60-second round, taps capped at 6 per message,
seq replay check, progress broadcast at most every 250 ms, results to the leaderboard with badges.
Write unit tests for the scoring rules. Then, with Chetan, build a Unity package that connects
using the ticket from myPartyTicket, batches taps every 250 ms and renders the server's progress,
on both WebGL and Android.
Done when: three browsers play a round and GET /leaderboard shows the results.
```

## Prompt 4: demo readiness (week 3)

```
Add stage throttling on the tap route, a message size check, CloudWatch alarms for Lambda errors
and authorizer denials, and a load-test script that simulates 12 players for one full round.
Give me the measured message counts and the expected cost of a 2-hour demo.
```
