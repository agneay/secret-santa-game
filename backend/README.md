# backend/ — core backend (account A)

**Owner:** Agneay B Nair · **Reveal workflow (`reveal/`):** Deeraj

Infrastructure as code for the host account: Cognito, the AppSync GraphQL API, DynamoDB tables,
the Draw and Dropout-repair Lambdas, the telemetry pipeline (Firehose → S3 → Athena) and CloudWatch alarms.

- Contract: [GraphQL schema](../docs/integration-contracts.md#1-graphql-schema--owner-agneay--used-by-chetan-deeraj) (copied to [`schema.graphql`](schema.graphql))
- Calls: the AI API (account D), signed with IAM. Mock answers until `aiBaseUrl` is set.
- Tooling: **AWS CDK in TypeScript**, Lambdas in TypeScript (Node.js 22, Arm). Decided 2026-12-17.
- Region: **us-east-1** (fixed for our projects).

## Layout

| Path | What it is |
| --- | --- |
| `bin/app.ts` | Entry point. Three stacks per stage: `SecretSanta-<stage>-Data`, `-Telemetry`, `-Api` |
| `lib/data-stack.ts` | DynamoDB tables (on-demand billing) |
| `lib/api-stack.ts` | Cognito, AppSync, resolvers, Lambdas, alarms, outputs |
| `lib/telemetry-stack.ts` | Firehose → S3 (by date) → Glue table → Athena workgroup |
| `schema.graphql` | The GraphQL schema with auth directives |
| `resolvers/` | AppSync JavaScript resolvers (simple reads and writes, run inside AppSync) |
| `lambda/` | `draw`, `dropout`, `gift-ideas`, `voice-line`; pure logic in `lambda/shared/` |
| `test/` | Unit tests for the draw and the dropout repair |

## Data model

| Table | Key | Notes |
| --- | --- | --- |
| Groups | `id` | name, budget, currency, organiser, off-limits pairs, status, revealAt |
| Members | `groupId` + `userId` | index `byUser` answers `myGroups` |
| Wishlists | `groupId` + `userId` | read only with the caller's own ID |
| Assignments | `groupId` + `giverId` | read only with the caller's own ID |
| PartyTickets | `groupId` + `userId` | written by `openParty`; deleted by TTL 2 days later |

Privacy rule: every "my…" resolver builds its key from the caller's sign-in token
(`ctx.identity.sub`), never from an argument. Lambdas never log who drew whom.

## Behaviour worth knowing

- **Draw:** tries for a single gift chain first (randomized backtracking), then any valid draw.
  If none exists, the error names the boxed-in players. 3 to 50 players.
- **Dropout:** follows "Dropping out" in the contract. After the draw, the repair changes as few
  givers as possible. Clients should re-read `myAssignment` when `onGroupUpdated` fires; a giver
  whose receiver changed sees the new name. The organiser can't drop out.
- **Display names** come from the Cognito `name` attribute (required at sign-up). Unity should
  send the **ID token** to AppSync, which carries that claim.
- **Joining** needs only the group ID, so share it only with the people you're inviting.
- **openParty** accepts IAM calls only. Deeraj's workflow role needs `appsync:GraphQL` on
  `<GraphqlApiArn>/types/Mutation/fields/openParty`. Its selection set should include every
  `Group` field the clients subscribe to, because subscribers receive exactly what the mutation returns.
- **setRevealAt** only stores the time. The reveal schedule itself belongs to `backend/reveal/`.
- **Telemetry:** send each event as one JSON object to the Firehose stream with the identity
  pool's credentials. Query in Athena with workgroup `secret-santa-<stage>` and table
  `secret_santa_<stage>.game_events`. One query may scan at most 1 GB.

## Commands

Run from `backend/`. Sign in first with `aws login --profile default`.

```powershell
npm install
npm test                     # unit tests
npm run build                # type check
npx cdk synth --strict       # templates into cdk.out/
npx cdk bootstrap            # once per account and Region
npx cdk diff                 # always look before deploying
npx cdk deploy --all         # sandbox (default stage)
npx cdk deploy --all -c stage=demo -c partyBaseUrl=<Party API URL> -c partyAccountId=<account C>
```

`--all` includes `SecretSanta-<stage>-Reveal`, Deeraj's reveal-night workflow (`reveal/`). The demo
stage refuses to synth without `partyBaseUrl`, so real groups never reveal into a mocked party.

Context values (in `cdk.json` or with `-c key=value`):

| Key | Meaning |
| --- | --- |
| `stage` | `sandbox` (default; data deleted on destroy) or `demo` (tables and user pool kept and protected) |
| `aiBaseUrl` | Deeraj's AI API base URL, a Lambda function URL (`https://<id>.lambda-url.<region>.on.aws`). Requests are signed for the Region in its hostname, since account D is in ap-southeast-2. Empty: `giftIdeas` and `myVoiceLine` return mock answers |
| `aiAccountId` | Account D's ID, so our Lambdas may call its function URLs |
| `partyBaseUrl` | Prasanna's Party API function URL (account C, ap-south-1). Empty: the reveal workflow uses a mocked `POST /party`, sandbox only |
| `partyAccountId` | Account C's ID, set together with `partyBaseUrl` or `leaderboardUrl` |
| `leaderboardUrl` | Prasanna's `LeaderboardUrl` function URL (account C). The `leaderboard` query calls its `GET /leaderboard`, signed for ap-south-1. Empty: mock totals for the group's members |
| `alarmEmail` | Optional. Alarm emails go here (confirm the subscription email); the reveal workflow's alarm uses the same topic |

## Hand-over to teammates (stack outputs)

After a deploy, `SecretSanta-<stage>-Api` prints `GraphqlUrl`, `UserPoolId`, `UserPoolClientId`
and `IdentityPoolId` for Chetan, `GraphqlApiArn` for Deeraj's workflow, and `GiftIdeasRoleArn` /
`VoiceLineRoleArn` for Deeraj to allow in account D. `-Telemetry` prints the stream name.
`-Api` also prints `LeaderboardRoleArn`, which Prasanna allows on `GET /leaderboard`.
`-Reveal` prints `RevealWorkerRoleArn`, which Deeraj allows on `POST /voice` and Prasanna on
`POST /party`, and `RevealStateMachineArn`, which you start with `{"groupId":"..."}`.

## Cost

Everything is on-demand; nothing bills by the hour. Expect well under $5 at hackathon scale.
Five CloudWatch alarms are about $0.50 a month. Tear down a sandbox with `npx cdk destroy --all`.
