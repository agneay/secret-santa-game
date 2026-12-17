# Prasanna: live reveal party

**AWS account:** C · **Folder:** `party/` · **Pairs with:** Chetan (Unity realtime module), Deeraj (reveal workflow)

## You own

- The GameLift Realtime server script and the unwrap minigame rules (server-authoritative)
- The GameLift fleet: the smallest Linux instance, scaled to 0 when idle
- The Party API: `POST /party` creates a game session plus a player session for each player;
  `GET /leaderboard` reads the leaderboard. Both are Lambda function URLs with `AWS_IAM` auth.
- The resource policy that lets account A's reveal-workflow role call them
- The leaderboard table (DynamoDB) in account C
- A Unity package that joins a session and syncs the minigame, built with Chetan
- The fallback: a turn-based party over AppSync, if GameLift is blocked or too slow to learn

## Tasks by phase

| Phase | Tasks | Done when |
| --- | --- | --- |
| Days 1–2 | Check that GameLift works on your account (free plan) and in the Region; a hello-world Realtime script | A test client connects to a session and gets a message |
| Week 1 | Party API returns a real session; resource policy for account A | Deeraj's workflow, or a curl with SigV4 from account A, gets `{ip, port, playerSessionIds}` |
| Week 2 | Unwrap minigame on the server, results written to the leaderboard, Unity package | Three editors play a round together |
| Week 3 | Fleet scaling, a dry-run demo session, teardown script | The fleet sits at 0 instances when nobody is playing |

## Cost rule

A GameLift instance costs about $0.09–0.11 an hour, or about $65 a month if it's left on.
Scale to 0, or delete the fleet, after every test session. Set Budgets alerts at $10, $25 and $50.

---

## Prompt 0: kickoff (paste first)

```
You are helping me build the live "reveal party" for a hackathon project: "Secret Santa: The Game",
a multiplayer Unity game on AWS. Read README.md and everything in docs/ before doing anything,
especially docs/architecture.md, docs/integration-contracts.md (section 2, Party API) and
docs/people/prasanna-party.md.

My role: I own party/ and AWS account C. The party uses Amazon GameLift Servers (Realtime).
Teammates: Agneay (backend/, account A, the host), Chetan (unity/), Deeraj (ai/ and the
reveal workflow in backend/reveal/, which calls my Party API). Don't edit their folders.

Constraints:
- Region <REGION>. All resources come from code in party/. Tag them project=secret-santa, owner=prasanna.
- I have $100 of free-tier credit, and GameLift bills per instance-hour. Always choose the cheapest
  Linux instance, minimum capacity 0, and remind me to scale down after tests. Warn me before
  any step that starts an instance.
- My account may be on the AWS free plan. First, tell me how to check whether GameLift is
  available to me. If it isn't, help me plan the fallback: a turn-based party over AppSync.
- The Party API must match docs/integration-contracts.md exactly. Auth is AWS_IAM on Lambda
  function URLs, and only account A's role (<ACCOUNT_A_ROLE_ARN>) may call them.
- Never commit secrets.

First, explain how GameLift Realtime works (script, fleet, game session, player session) in
under 200 words, then propose the folder structure and the order of work. Don't write code
until I approve.
```

## Prompt 1: hello-world Realtime session (days 1–2)

```
Write a minimal GameLift Realtime server script that accepts players, echoes a "hello <player>"
message to everyone, and ends the session when everyone leaves. Then give me the exact steps
(as IaC in party/ where possible) to upload the script, create the smallest fleet with
min 0 / max 1 instances, and create a test game session. Include the commands to scale back to 0.
Done when: a test client joins and gets the hello message, and the fleet is back at 0 afterwards.
```

## Prompt 2: Party API (week 1)

```
Implement POST /party and GET /leaderboard as Lambda function URLs with AWS_IAM auth, matching
docs/integration-contracts.md, section 2. POST /party: create a game session for up to 12
players (or reuse an active one for the same groupId), create a player session for each
playerId, and return {gameSessionId, ip, port, playerSessionIds}. Add a resource-based policy
that allows only <ACCOUNT_A_ROLE_ARN>. Include a SigV4 test script I can run from account A.
Done when: the test script gets a valid response, and an unsigned request gets 403.
```

## Prompt 3: unwrap minigame and leaderboard (week 2)

```
Design and implement a 60-second "unwrap" minigame on the Realtime server. The server is the
authority: clients send taps or swipes, the server keeps score, broadcasts progress every
200 ms and announces the winner. Then write results to the DynamoDB leaderboard (groupId,
userId, score, badges). With Chetan, build a Unity package that connects with the
playerSessionId, sends inputs and renders the updates on Android and WebGL. Check that the
Realtime client library works on WebGL, and tell me the workaround if it doesn't.
Done when: three editors play a round and the leaderboard shows the results.
```

## Prompt 4: fallback without GameLift (only if needed)

```
GameLift isn't workable for us (<REASON>). Design the same unwrap minigame as a turn-based
party over AppSync subscriptions in account A: no game servers, rounds of 10 seconds, with the
score kept by a Lambda. Keep the same Party API shape where you can, so Chetan's code barely
changes. List what Agneay must add to the schema.
```

## Prompt 5: demo readiness (week 3)

```
Write a teardown script and a pre-demo script: one scales the fleet to 1 instance 15 minutes
before the demo, the other scales it back to 0 afterwards. Add a CloudWatch alarm that warns
me if an instance runs for more than 3 hours. Give me the expected cost of a 2-hour demo.
```
