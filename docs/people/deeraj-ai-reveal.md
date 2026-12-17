# Deeraj: AI touches and reveal night

**AWS accounts:** D (AI API) and A (reveal workflow, deployed through Agneay's backend)
**Folders:** `ai/`, `backend/reveal/` · **Pairs with:** Agneay (workflow in account A), Prasanna (Party API)

## You own

- The AI API in account D, as Lambda function URLs with `AWS_IAM` auth:
  - `POST /ideas`: Bedrock gift ideas within budget, from a wishlist
  - `POST /voice`: a Polly voice line, cached in S3 and returned as a presigned URL
- The resource policy that lets account A's roles call them
- The reveal-night workflow in `backend/reveal/` (it runs in account A):
  - EventBridge Scheduler: a wishlist-deadline nudge and the reveal-day trigger
  - Step Functions: for each group, pre-generate voice lines → call the Party API → `openParty` in AppSync with each player's ticket → push invites
  - SNS mobile push (Android through Firebase), plus in-game alerts as the fallback

## Tasks by phase

| Phase | Tasks | Done when |
| --- | --- | --- |
| Days 1–2 | Turn on access to a small Bedrock model in the Region; a Polly test; mock AI API | Mocks return the contract shapes |
| Week 1 | Real `/ideas` and `/voice`; resource policy; first version of the reveal workflow with mocked party and push | The workflow runs for a test group and produces voice URLs |
| Week 2 | Schedules, SNS push through Firebase, real Party API call, AppSync publish | A scheduled test reveal pushes a phone and opens the party |
| Week 3 | Voice-clip polish (Santa style), the demo script and story, cost check | A dry run of the demo, timed |

---

## Prompt 0: kickoff (paste first)

```
You are helping me build the AI features and the reveal-night workflow for a hackathon project:
"Secret Santa: The Game", a multiplayer Unity game on AWS. Read README.md and everything in docs/
before doing anything, especially docs/architecture.md, docs/integration-contracts.md
(sections 2 and 3) and docs/people/deeraj-ai-reveal.md.

My role:
1. ai/ in AWS account D: an AI API with POST /ideas (Amazon Bedrock) and POST /voice
   (Amazon Polly → S3 → presigned URL), as Lambda function URLs with AWS_IAM auth that only
   account A's roles (<ACCOUNT_A_ROLE_ARNS>) can call.
2. backend/reveal/, deployed into account A with Agneay's IaC (<Amplify Gen 2 | CDK>):
   EventBridge Scheduler, a Step Functions reveal workflow and SNS push.
Teammates: Agneay (backend/, account A), Chetan (unity/), Prasanna (party/, account C, Party API).
Don't edit their folders, except backend/reveal/.

Constraints:
- Region <REGION>. Tag everything project=secret-santa, owner=deeraj.
- I have $100 of free-tier credit. Use the cheapest Bedrock text model that's good enough,
  cap max tokens, and cache results. Polly: standard voices unless I say otherwise.
- Contracts in docs/integration-contracts.md are fixed. Propose changes; don't make them silently.
- Never commit secrets (Firebase server keys go in Secrets Manager or SSM, never in Git).

First, propose a plan: the ai/ structure, the Bedrock model choice with a cost estimate per
100 calls, the Step Functions states, and the order of work. Don't write code until I approve.
```

## Prompt 1: AI API (days 1 – week 1)

```
Implement POST /ideas: take {wishlist, budget, currency} and return at most 5 gift ideas, each
within budget, as {ideas: [...]}. Use Bedrock with a strict prompt and JSON output. Validate
the output; on failure, retry once, then fall back to a small curated list. Cache by a hash of
(wishlist, budget) in DynamoDB or S3 for 24 hours.
Implement POST /voice: take {playerId, text}, call Polly, store the MP3 in a private S3 bucket,
and return a presigned URL that lasts 2 hours.
Both are function URLs with AWS_IAM auth and a resource policy for <ACCOUNT_A_ROLE_ARNS>.
Include a SigV4 test script.
Done when: the test script gets ideas and a playable MP3 URL, and an unsigned request gets 403.
```

## Prompt 2: reveal-night workflow (week 1–2)

```
In backend/reveal/, define (with <Amplify Gen 2 | CDK>) a Step Functions state machine that,
given groupId:
1. reads the members and their assignments (with Agneay's IAM-authorized AppSync mutation or a direct read: ask him which),
2. for each member, calls POST /voice with "Ho ho ho! You drew <name>!" to cache the clip
   (a Map state; at most 5 at a time). Players fetch fresh links later through myVoiceLine,
3. calls Prasanna's POST /party with the playerIds,
4. calls the IAM-only openParty mutation with one {userId, gameSessionId, ip, port, playerSessionId}
   ticket per player, which sets the group to REVEALED,
5. sends an SNS push "Your Secret Santa reveal is live!".
Use the HTTP Task or a small Lambda for the SigV4 calls. Add retries and a catch that raises a CloudWatch
alarm and leaves the group DRAWN, so the workflow can be run again. Also define EventBridge Scheduler schedules: a nudge 24 hours before the
wishlist deadline, and the reveal at the group's revealAt.
Done when: starting it by hand for a test group completes, with mocks where a teammate isn't ready.
```

## Prompt 3: push notifications (week 2)

```
Set up SNS mobile push for Android through Firebase Cloud Messaging: the platform application,
endpoint registration from Unity (tell Chetan the exact call), and storage for each player's
endpoint ARN. Keep the FCM credentials in Secrets Manager or SSM, never in Git. For WebGL and
iOS, fall back to an in-game alert through AppSync.
Done when: a scheduled test reveal buzzes my Android phone.
```

## Prompt 4: demo script and cost check (week 3)

```
Write a 3-minute demo script for judges that shows: joining a group, the wishlist with AI ideas,
the draw, a dropout being repaired, the scheduled reveal with Santa's voice, the live party and
the leaderboard. Then estimate what account D has spent so far, and what the demo will cost
across all four accounts.
```
