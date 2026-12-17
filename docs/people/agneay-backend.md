# Agneay B Nair: core backend and integration lead

**AWS account:** A (host) · **Folder:** `backend/` · **Also:** reviews `backend/reveal/` (Deeraj)

## You own

- Infrastructure as code for account A (choose Amplify Gen 2 or CDK on day 1)
- Cognito user pool and identity pool
- AppSync GraphQL API: the schema, resolvers and auth rules (wishlist owner-only, assignment giver-only, `runDraw` organiser-only)
- DynamoDB tables: groups, members, wishlists, assignments
- The Draw Lambda (no self-matches, no off-limits pairs, one chain where possible) and the Dropout-repair Lambda
- The `giftIdeas` resolver, which calls Deeraj's AI API (SigV4, cross-account)
- Telemetry: Firehose → S3 → Athena; CloudWatch alarms
- IAM roles in account A for Chetan, Prasanna and Deeraj
- The final deploy and integration sessions

## Tasks by phase

| Phase | Tasks | Done when |
| --- | --- | --- |
| Days 1–2 | Repo set up, Region chosen, IaC tool picked, IAM roles for teammates, schema frozen | `schema.graphql` merged; teammates can assume their roles |
| Week 1 | Cognito, AppSync and tables deployed; Draw Lambda; mock resolvers for gift ideas | Chetan can sign in and run a draw from Unity against your sandbox |
| Week 2 | Dropout repair, real `giftIdeas` resolver, Firehose pipeline, alarms | A dropout re-links the chain with the smallest change, and only the affected givers are told |
| Week 3 | Final deploy from `main`, load test with ~20 fake players, demo data | Demo runs end to end in account A |

## You hand over

- `backend/schema.graphql` and the AppSync endpoint, plus Cognito IDs, to Chetan and Deeraj
- Test users and a seeded test group
- IAM role ARNs that accounts C and D must allow on their function URLs

---

## Prompt 0: kickoff (paste first)

```
You are helping me build the core backend for a hackathon project: "Secret Santa: The Game",
a multiplayer Unity game on AWS. Read README.md and everything in docs/ before doing anything,
especially docs/architecture.md, docs/integration-contracts.md and docs/people/agneay-backend.md.

My role: core backend and integration lead. I own backend/ and AWS account A (the host).
Teammates own unity/ (Chetan), party/ (Prasanna, account C) and ai/ plus backend/reveal/
(Deeraj, account D). Don't edit their folders.

Constraints:
- AWS Region: <REGION>. Everything is defined as code in backend/ (we chose <Amplify Gen 2 | CDK in TypeScript>).
- Tag every resource project=secret-santa, owner=agneay.
- I have $100 of free-tier credit that can't move between accounts. Prefer on-demand,
  serverless, always-free options. Never create anything that bills by the hour unless I approve it.
- Don't join or create an AWS Organization.
- Never write secrets into files. Use IAM roles.
- The GraphQL schema in docs/integration-contracts.md is the contract. Propose changes to it;
  don't change it silently.

First, give me a short plan for backend/: folder structure, the stacks or resources you'll
create, and the order. Ask me anything you need to decide. Don't write code until I approve the plan.
```

## Prompt 1: schema and data model (days 1–2)

```
Turn the draft GraphQL schema in docs/integration-contracts.md into backend/schema.graphql
with AppSync auth directives: Cognito user pool by default; IAM for the reveal workflow.
Design the DynamoDB tables (keys, GSIs) for groups, members, wishlists and assignments, so that:
- a player can read only their own wishlist and their own assignment,
- the organiser can run the draw,
- "my groups" is one query.
Explain the access patterns in a table, then write the schema and the table definitions.
Done when: it deploys to my sandbox and I can run createGroup, joinGroup and saveWishlist
from the AppSync console with two test users.
```

## Prompt 2: Draw and Dropout-repair Lambdas (week 1–2)

```
Write the Draw Lambda (TypeScript or Python, your recommendation) for runDraw(groupId).
Rules: no one draws themselves; no off-limits pair (in either direction); prefer a single
cycle through everyone. If no valid draw exists, return a clear error that names the
blocking constraints. Use a randomized backtracking search; groups are under 50 people.
Write assignments so each giver can read only their own.

Then write Dropout repair for dropOut(groupId): remove the person and re-link only their
giver to their receiver, if that pair is allowed. Otherwise make the smallest local swap,
and tell only the givers whose receiver changed. Never reveal other assignments. Follow the
"Dropping out" rules in docs/integration-contracts.md (before the draw, after it, after reveal).

Include unit tests: 3 people, 10 people with 5 off-limits pairs, an impossible case, and a dropout.
Done when: the tests pass and runDraw works from AppSync for a 6-person test group.
```

## Prompt 3: cross-account gift ideas (week 2)

```
Implement the giftIdeas(groupId) resolver as a Lambda in account A that calls Deeraj's AI API
(POST /ideas) in account D. It's a Lambda function URL with AWS_IAM auth, at <AI_FUNCTION_URL>.
Sign the request with SigV4 using the Lambda's role. Read the caller's wishlist and the group's
budget from DynamoDB first. Give me the exact role ARN Deeraj must allow in his resource policy.
Until <AI_FUNCTION_URL> exists, return mock ideas behind a config flag.
Done when: Unity's wishlist screen shows real ideas from Bedrock.
```

## Prompt 4: telemetry and alarms (week 2)

```
Add a Firehose delivery stream that writes game events (format in docs/integration-contracts.md,
section 4) to S3, partitioned by date, plus an Athena table over it. Give the Cognito identity
pool's authenticated role permission to PutRecord on that stream only. Add CloudWatch alarms
for Lambda errors and AppSync 5xx. Keep everything inside free-tier limits where possible,
and tell me the expected monthly cost.
Done when: I can run SELECT eventType, count(*) ... in Athena on test events.
```

## Prompt 5: final deploy and load test (week 3)

```
Help me deploy backend/ from main into account A for the demo, then write a small script
that creates ~20 fake players in one group, saves wishlists, runs the draw, drops one
player out and checks that the invariants hold. Then give me a checklist to tear down or
scale down everything that costs money after the demo.
```
