# `party/` — Live Reveal Party (Project C, Milestone 2)

**Owner:** Prasanna (`owner=prasanna`, `project=secret-santa`)

## 1. Project Purpose

`party/` implements the **serverless WebSocket live reveal party** for *Secret Santa: The Game* in AWS Account C, replacing Amazon GameLift (see [docs/party-architecture.md](../docs/party-architecture.md)).

- **No game servers:** Runs on API Gateway WebSockets, AWS Lambda (Node.js 22, ARM64), AWS Step Functions Standard, and Amazon DynamoDB (`PAY_PER_REQUEST`).
- **Server-authoritative gameplay:** The server owns the 5 s countdown, 60 s round window, tap cap (`min(n, 6)`), sequence replay checks, 250 ms throttled progress broadcasts, Step Functions finalization, and leaderboard persistence.

### Status Matrix

| Component / Activity | Status |
| --- | --- |
| Milestone 1: CDK scaffold, DynamoDB tables, 128-bit token utilities, WebSocket API, `$connect` authorizer, `$connect`/`$disconnect`/`echo`, seed & client scripts | **Merged (`main`, PR #11)** |
| Milestone 2: `POST /party`, `GET /leaderboard`, `sync`/`start`/`tap` routes, lobby & replay support, Step Functions Standard 60 s timer, finalizer, scoring & badges, SigV4 smoke test, Unity contract | **Implemented & Tested Locally (Mocked AWS)** |
| TypeScript build (`npm run build`), Vitest suite (`npm test`), CDK strict synth (`npx cdk synth --strict -c region=...`) | **Verified Locally** |
| Live AWS deployment (`cdk bootstrap` / `cdk deploy`) | **Not Yet Deployed** |
| Cross-account Account A `<ACCOUNT_A_ROLE_ARN>` binding & Unity `GET /leaderboard` auth path | **Blocked on External Team Decisions** |

## 2. Architecture Overview

```mermaid
flowchart LR
  A["Account A Reveal Workflow\n(Step Functions)"] -->|"SigV4 (AWS_IAM)"| PA["POST /party\n(Lambda Function URL)"]
  PA --> ST[("DynamoDB\nPartyState Table\n(PK, SK, TTL expiresAt)")]
  U["Unity / Test Clients\n(wss://.../prod?party=...&token=...)"] --> WS["API Gateway WebSocket API\n(prod stage, safe logs)"]
  WS -->|"$connect REQUEST authorizer"| AU["Authorizer Lambda\n(SHA-256 constant-time)"]
  AU -->|Get/Query| ST
  WS -->|"$connect / $disconnect / sync / echo / start / tap"| RT["Route Lambdas"]
  RT <--> ST
  RT -->|"StartExecution"| SFN["Step Functions Standard\n(Wait endsAt -> Finalize)"]
  SFN --> FN["Finalize Lambda"]
  FN --> ST
  FN --> LB[("DynamoDB\nLeaderboard Table\n(groupId, userId)")]
  RT & FN -->|"@connections (<=4 concurrency)"| WS
  LB -->|"GET /leaderboard (AWS_IAM)"| LBFN["Leaderboard Lambda URL"]
```

## 3. Directory Structure

```text
party/
├── README.md
├── docs/unity-integration.md              # Implemented WebSocket/Unity contract for Chetan
├── package.json
├── tsconfig.json
├── cdk.json
├── vitest.config.ts
├── bin/app.ts                             # CDK entrypoint (Data + Realtime stacks)
├── lib/
│   ├── config.ts                          # Stage, region, account, callerRoleArns validation
│   ├── party-data-stack.ts                # DynamoDB stack & outputs
│   ├── party-realtime-stack.ts            # WebSocket API, RoundTimer SFN, HttpApi URLs & outputs
│   └── constructs/
│       ├── party-state-table.ts
│       ├── leaderboard-table.ts
│       ├── websocket-api.ts               # $connect, $disconnect, sync, echo, start, tap
│       ├── round-timer.ts                 # Step Functions Standard Wait + FinalizeRound
│       └── party-api.ts                   # AWS_IAM Function URLs + parameterized cross-account policy
├── lambda/
│   ├── api/{create-party,get-leaderboard}.ts
│   ├── authorizer/connect.ts
│   ├── game/{finalize,scoring}.ts
│   ├── websocket/{connect,disconnect,echo,start,sync,tap}.ts
│   ├── shared/{connection-cleanup,dynamodb,responses,types,validation}.ts
│   └── utils/{broadcast,token-hash,websocket-management}.ts
├── scripts/{seed-party,websocket-client,sigv4-test}.ts
└── test/                                  # Vitest unit, mocked integration, and CDK assertion suites
```

## 4. Party API (`AWS_IAM` Lambda Function URLs)

### `POST /party`
- **Request:** `{ "groupId": "g-123", "playerIds": ["u-1", "u-2", "u-3"] }` (`1..12` unique valid user IDs)
- **Response (`200`):**
  ```json
  {
    "gameSessionId": "pty-...",
    "endpoint": "wss://<api-id>.execute-api.<region>.amazonaws.com/prod",
    "expiresAt": "2026-12-24T22:00:00.000Z",
    "playerSessionIds": {
      "u-1": "<128-bit raw join token>",
      "u-2": "<128-bit raw join token>"
    }
  }
  ```
- **Idempotency & Concurrency:** Uses DynamoDB `TransactWriteCommand` (`attribute_not_exists(PK) OR expiresAt <= :nowEpoch`) to prevent duplicate active parties. Retrying while `status = LOBBY` with matching `playerIds` and zero `CONNECTED` players reuses the same `gameSessionId` and issues **new** tokens (callers must use the tokens from the latest response); retries after players connect or start return `409`.

### `GET /leaderboard?groupId=g-123[&limit=50&nextToken=...]`
- **Response (`200`):** `{ "groupId": "g-123", "entries": [ { "userId": "u-1", "score": 140, "badges": ["fast-unwrapper", "participant"] } ] }`
- **Ordering:** Sorted deterministically by `score` descending, then `userId` ascending. Never exposes `tokenHash` or `connectionId`.
- **Unresolved Auth Note:** Both Function URLs enforce `AuthType: AWS_IAM`. `CreatePartyUrl` is intended for Account A's reveal workflow role; `LeaderboardUrl` accepts parameterized `leaderboardCallerRoleArns` until the team confirms whether Unity reads leaderboard via an AppSync proxy or direct IAM.

## 5. Game State Machine, Scoring & Badges

- **Lifecycle States:** `LOBBY` → `RUNNING` (sets `startsAt = now + 5s`, `endsAt = startsAt + 60s`, launches Step Functions Standard `Wait` on `endsAt`) → `FINALIZING` (conditional lock tied to `#round` & `endsAt`) → `COMPLETED` (writes Leaderboard, commits completion, then broadcasts `results` and records `resultsBroadcastAt`). Sending `start` from `COMPLETED` resets round scores/seq/timestamps/delivery markers atomically, increments `round`, and launches another round.
- **Stale-Timer Protection (H-1):** Step Functions passes immutable `{ gameSessionId, partyId, groupId, round, endsAt }` using deterministic name `<partyId>-r<round>-<startsAtMs>`. `finalizePartyRound` validates positive integer `round` + ISO `endsAt`, verifies `meta.round === event.round && meta.endsAt === event.endsAt`, and embeds both in DynamoDB `ConditionExpression`s; stale executions return `SKIPPED_STALE_ROUND` with zero side effects (including after rollback from ambiguous `StartExecution` timeouts).
- **`FINALIZING` Recovery (M-1):** `RoundTimer` retries `FinalizeRound` 3 times (`2s`, `4s`, `8s`) while safely resuming `FINALIZING` via idempotent `Leaderboard` `PutCommand`s. If retries exhaust, Step Functions transitions via `Catch` (`States.ALL`) to `RecordFinalizeFailure` -> `FinalizationFailed` (`Fail`), storing `finalizeError` & `finalizeFailedAt` on `META` without marking incomplete work `COMPLETED`. Operators/automation can safely re-run finalization by invoking `FinalizeFn` (or starting recovery) with `{ "partyId": "<id>", "round": <round>, "endsAt": "<endsAt>" }`; stale recovery calls targeting older rounds are rejected cleanly.
- **Results Broadcast Retry (M-2):** Score/leaderboard finalization (`COMPLETED`) is decoupled from WebSocket push completion (`resultsBroadcastAt`). If `@connections` fails partially (`failed > 0`), `resultsBroadcastAt` stays unset and `FinalizeFn` throws `BroadcastIncompleteError` so Step Functions retries **only** the `results` broadcast without rewriting `Leaderboard` or badges; reconnecting clients calling `sync` also receive `results` directly once `COMPLETED` is committed. Delivery is retryable at-least-once (idempotent per `round` on Unity), not exactly-once.
- **Tap Scoring:** Positive integer `n` (`1..1000`), enforced via continuous server-side token bucket (`capacity = 6` taps, refill `24 taps/sec`, zero minimum-1-per-message bypass) + cumulative round-window ceiling (`<= 1440` taps per 60 s round), optimistic `lastTapAtMs` + `tapTokens` concurrency lock (`429 RATE_LIMITED` / `409 TAP_CONFLICT`), strict monotonic `seq > lastSeq`, and `250 ms` throttled progress broadcasts.
- **Leaderboard Persistence Model:** Group `Leaderboard` records (`groupId` PK, `userId` SK) **accumulate** player `score`s and **union** earned `badges` across multiple finalized rounds/parties within the same `groupId` using conditional optimistic `UpdateCommand` + `appliedRoundKeys` (`<partyId>#r<round>`), preventing overwrites on replay and preventing double-counting on retries/duplicate finalization. Different `groupId`s remain strictly isolated.
- **Proposed Badge Rules *(Pending Team Approval)*:**
  - `fast-unwrapper`: top scorer(s) with `score > 0`
  - `speed-demon`: `score >= 600`
  - `participant`: `score >= 1`
  - Configurable via `BadgeConfig` in [lambda/game/scoring.ts](lambda/game/scoring.ts).

## 6. DynamoDB Data Model

### `PartyState` (`SecretSanta-<stage>-Party-State`, `PAY_PER_REQUEST`, TTL `expiresAt`)
| Item | `PK` | `SK` | Key Attributes |
| --- | --- | --- | --- |
| Group → Party | `GROUP#<groupId>` | `PARTY` | `groupId`, `partyId`, `expiresAt` |
| Party metadata | `PARTY#<partyId>` | `META` | `groupId`, `status`, `round`, `startsAt`, `endsAt`, `startsAtEpochMs`, `endsAtEpochMs`, `lastBroadcastAtMs`, `timerExecutionArn`, `winnerId`, `finalizedAt`, `resultsBroadcastAt`, `resultsBroadcastSummary`, `finalizeAttempts`, `finalizeError`, `finalizeFailedAt`, `expiresAt` |
| Player record | `PARTY#<partyId>` | `PLAYER#<userId>` | `groupId`, `userId`, `tokenHash`, `connectionId`, `connectionStatus`, `score`, `lastSeq`, `lastTapAtMs`, `badges`, `expiresAt` |
| Connection record | `CONN#<connectionId>` | `META` | `connectionId`, `partyId`, `groupId`, `userId`, `connectionStatus`, `expiresAt` |

### `Leaderboard` (`SecretSanta-<stage>-Party-Leaderboard`, `PAY_PER_REQUEST`)
- `groupId` (PK), `userId` (SK), `score`, `badges`, `partyId`, `updatedAt`.

## 7. Security & Cross-Account Configuration

- **128-bit join tokens:** `crypto.randomBytes(16)` (`base64url`); only SHA-256 hex digests stored in DynamoDB and checked via `crypto.timingSafeEqual`.
- **Zero token logging:** Authorizer, route Lambdas, API Gateway stage logs, and Step Functions logs (`includeExecutionData: false`) omit raw tokens, query strings, and payloads.
- **Cross-account parameters (no hardcoded ARNs, strict role-ARN-only):**
  - `-c callerRoleArns=<AccountA_RevealRoleArn>` (for `POST /party`, and default for `GET /leaderboard`)
  - `-c leaderboardCallerRoleArns=<OptionalRoleArn>` (override for `GET /leaderboard`)
  - `-c permissionsBoundaryArn=arn:aws:iam::<account>:policy/<boundary-name>` (**fail-closed default:** required customer-managed IAM permissions boundary applied to all CloudFormation-created Account C service roles; the policy must already exist in IAM prior to `cdk deploy` and is never applied to external CDK bootstrap roles. For emergency isolated sandbox testing only, `-c allowUnboundedSandbox=true` opts out of the boundary; `demo` prohibits unbounded mode.)
- **Expected ARN formats:** `arn:aws:iam::<12-digit-account>:role/<role-name>` and `arn:aws:iam::<12-digit-account>:policy/<policy-name>`

## 8. Commands (Local Build, Tests, Synthesis, Dev Tools)

Run from `party/`:

```powershell
npm install
npm run build                                    # tsc --noEmit
npm test                                         # Vitest unit, mocked integration, and CDK tests
npx cdk synth --strict -c permissionsBoundaryArn=arn:aws:iam::<ACCOUNT_C_ID>:policy/SecretSantaPartyRuntimeBoundary  # Uses ap-south-1 from cdk.json
```

### Seed & Multi-User WebSocket Testing (Future Sandbox)
```powershell
# Dry-run seed (no AWS writes):
npx tsx scripts/seed-party.ts --group g-dev --users "u-1,u-2"

# Explicit sandbox write:
npx tsx scripts/seed-party.ts --group g-dev --users "u-1,u-2" --write-aws --table SecretSanta-sandbox-Party-State --region ap-south-1 --profile <NON_ROOT_PROFILE>

# WebSocket client (pass the bare WebSocketUrl / PartyTicket.endpoint; client appends ?party=...&token=...):
npx tsx scripts/websocket-client.ts --endpoint wss://<api-id>.execute-api.ap-south-1.amazonaws.com/prod --party <partyId> --token <rawToken> --stay-open

# SigV4 Party API smoke test:
npx tsx scripts/sigv4-test.ts <CreatePartyUrl> <LeaderboardUrl>
```

## 9. Deployment Prerequisites & Known Limitations

1. **Account C Region Confirmed (`ap-south-1`, Asia Pacific – Mumbai):** Configured in [cdk.json](cdk.json) and recorded in [docs/integration-contracts.md](../docs/integration-contracts.md); Account A (`us-east-1`) must sign Party Function URL requests for region `ap-south-1`.
2. **Non-root IAM identity & AWS Budgets:** Do not deploy using your root account identity (`arn:aws:iam::<ACCOUNT_C_ID>:root`). Create a least-privilege IAM user/role with a non-root CLI profile and configure AWS Budgets alerts (e.g., \$5 / \$10 / \$25 actual & forecasted) before running `cdk bootstrap` or `cdk deploy`.
3. **Obtain `<ACCOUNT_A_ROLE_ARN>`** from Deeraj (`backend/reveal/`) for `-c callerRoleArns=...` and resolve Unity's `GET /leaderboard` auth design (AppSync proxy vs Cognito IAM) with Agneay and Chetan.
4. **Live AWS integration tests remaining:** All automated tests currently use local Vitest mocks (`createInMemoryDdb` expression subset simulator + mocked SDK clients) and CDK synthesis assertions; end-to-end live AWS sandbox testing awaits deployment.
5. **Unity integration:** See [docs/unity-integration.md](docs/unity-integration.md) for Chetan's full client contract.
