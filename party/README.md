# `party/` — Live Reveal Party (Project C, Milestone 1 Foundation)

**Owner:** Prasanna (`owner=prasanna`, `project=secret-santa`)

## 1. Project Purpose

`party/` implements the **serverless WebSocket reveal party** for *Secret Santa: The Game* in AWS Account C, replacing the original Amazon GameLift design (see [docs/party-architecture.md](../docs/party-architecture.md)).

- **No game servers:** Uses API Gateway WebSockets, AWS Lambda (Node.js 22, ARM64), and Amazon DynamoDB (`PAY_PER_REQUEST`).
- **Milestone 1 scope:** Establishes the CDK v2 foundation, DynamoDB tables, secure 128-bit join-token utilities, WebSocket API (`$connect` + `REQUEST` authorizer, `$disconnect`, `echo`), local development seed utility, Node.js WebSocket test client, and unit/infrastructure tests.

## 2. Architecture Overview (Milestone 1)

```mermaid
flowchart LR
  C["Node.js WebSocket Client\n(wss://.../prod?party=...&token=...)"] --> WS["API Gateway WebSocket API\n(stage: prod, safe access logs)"]
  WS -->|"$connect REQUEST authorizer"| AU["Authorizer Lambda\n(SHA-256 constant-time check)"]
  AU -->|Read-only| ST[("DynamoDB\nPartyState Table\n(PK, SK, TTL expiresAt)")]
  WS -->|"$connect / $disconnect / echo"| RT["Route Lambdas\n(connect, disconnect, echo)"]
  RT -->|Read / Write| ST
  RT -->|"@connections POST"| WS
  LB[("DynamoDB\nLeaderboard Table\n(groupId, userId)")]
```

### Status Matrix

| Component / Activity | Status |
| --- | --- |
| CDK stacks (`PartyDataStack`, `PartyRealtimeStack`), WebSocket API, DynamoDB tables, authorizer, `$connect`, `$disconnect`, `echo`, token utils, seed & test client | **Implemented** |
| TypeScript compilation (`npm run build`) & Vitest unit/infrastructure suite (`npm test`) | **Tested locally** |
| Strict CloudFormation synthesis (`npx cdk synth --strict -c region=...`) | **Synthesized locally** |
| AWS Account C deployment (`cdk bootstrap` / `cdk deploy`) | **Not yet deployed** |
| `POST /party`, `GET /leaderboard`, `start`, `tap`, Step Functions 60s round timer, badges, Unity package, cross-account Account A policy | **Planned for Milestone 2** |

## 3. Directory Structure

```text
party/
├── README.md
├── package.json
├── package-lock.json
├── tsconfig.json
├── cdk.json
├── vitest.config.ts
├── .gitignore
├── bin/app.ts                             # CDK entrypoint (Data + Realtime stacks, tags)
├── lib/
│   ├── config.ts                          # Stage, region, account validation
│   ├── party-data-stack.ts                # DynamoDB stack & outputs
│   ├── party-realtime-stack.ts            # WebSocket API stack & outputs
│   └── constructs/
│       ├── party-state-table.ts           # Single-table PartyState construct (PK/SK + TTL)
│       ├── leaderboard-table.ts           # Leaderboard table construct (groupId/userId)
│       └── websocket-api.ts               # WebSocketApi, prod stage, routes, authorizer, IAM
├── lambda/
│   ├── authorizer/connect.ts              # Lambda REQUEST authorizer for $connect
│   ├── websocket/{connect,disconnect,echo}.ts
│   ├── shared/{dynamodb,responses,types,validation}.ts
│   └── utils/{token-hash,websocket-management}.ts
├── scripts/
│   ├── seed-party.ts                      # Dev seed utility (dry-run by default)
│   └── websocket-client.ts                # Node.js 22 WebSocket test client
└── test/                                  # Vitest unit & CDK assertion suites
```

## 4. DynamoDB Access Patterns

### Party State Table (`SecretSanta-<stage>-Party-State`, `PAY_PER_REQUEST`, TTL `expiresAt`)

| Item | `PK` | `SK` | Purpose / Access Pattern |
| --- | --- | --- | --- |
| Group → Party | `GROUP#<groupId>` | `PARTY` | Lookup open party for a group (`GetItem`) |
| Party metadata | `PARTY#<partyId>` | `META` | Party status (`LOBBY`, etc.) & expiration check (`GetItem`) |
| Player record | `PARTY#<partyId>` | `PLAYER#<userId>` | Stores `tokenHash` (SHA-256), `connectionId`, `connectionStatus` (`Query` prefix `PLAYER#` or `GetItem`) |
| Active connection | `CONN#<connectionId>` | `META` | Resolve `partyId`, `groupId`, `userId` from `connectionId` (`GetItem`) |

### Leaderboard Table (`SecretSanta-<stage>-Party-Leaderboard`, `PAY_PER_REQUEST`)

- Keys: `groupId` (String PK), `userId` (String SK); attributes: `score`, `badges`, `updatedAt`.

## 5. Prerequisites

- **Node.js 22** (tested with `v22.14.0`) and **npm 10+**
- **AWS CLI v2** (for future non-root deployments; **no AWS account or credentials are required** for local build, tests, or `cdk synth`)

## 6. Installation, Build, Test, and Synthesis Commands

Run from `party/`:

```powershell
npm install                                      # Install dependencies
npm run build                                    # Strict TypeScript check (tsc --noEmit)
npm test                                         # Run all Vitest unit & CDK assertion tests
npx cdk synth --strict -c region=ap-south-1      # Synthesize CloudFormation locally (non-deploying test region)
```

> **Note:** `cdk synth` requires an explicit `-c region=<aws-region>` (or `CDK_DEFAULT_REGION`) because Account C's fixed project region is not yet confirmed in `docs/integration-contracts.md`. It never silently defaults to `us-east-1`.

## 7. Configuration

| Context / Env Key | Values | Behavior |
| --- | --- | --- |
| `-c stage=...` | `sandbox` (default) \| `demo` | `sandbox` uses `RemovalPolicy.DESTROY` and 7-day logs; `demo` uses `RemovalPolicy.RETAIN`, `deletionProtection: true`, PITR, and 30-day logs |
| `-c region=...` or `CDK_DEFAULT_REGION` | Valid AWS region (e.g. `ap-south-1`) | Required explicitly; synthesis fails safely if omitted |
| `-c account=...` or `CDK_DEFAULT_ACCOUNT` | 12-digit AWS account ID (optional) | Optional for local synth; validated if supplied |

Mandatory tags applied to all resources: `project=secret-santa`, `owner=prasanna`, `stage=<stage>`.

## 8. Local Development, Seed Utility & WebSocket Client

### Development Seed Utility (`scripts/seed-party.ts`)
- **Dry-run by default** (never touches AWS without `--write-aws`):
  ```powershell
  npx tsx scripts/seed-party.ts --group g-dev --users "u-1,u-2"
  ```
- **Future sandbox write (explicit flag required; conditional writes prevent silent overwrites):**
  ```powershell
  npx tsx scripts/seed-party.ts --group g-dev --users "u-1,u-2" --write-aws --table SecretSanta-sandbox-Party-State --region <REGION> --profile <NON_ROOT_PROFILE>
  ```
- **Add additional players to an existing party without overwriting `GROUP#` or `META`:**
  ```powershell
  npx tsx scripts/seed-party.ts --group g-dev --party <partyId> --users u-3 --add-players --write-aws --table SecretSanta-sandbox-Party-State --region <REGION> --profile <NON_ROOT_PROFILE>
  ```
- Prints `partyId` and one-time development `rawJoinToken`s. **Raw tokens are never stored in DynamoDB**—only their SHA-256 hex digests (`tokenHash`) are written.

### Node.js WebSocket Test Client (`scripts/websocket-client.ts`)
```powershell
npx tsx scripts/websocket-client.ts --endpoint wss://<api-id>.execute-api.<region>.amazonaws.com/prod --party <partyId> --token <rawJoinToken> --message "hello"
```
Add `--stay-open` to keep the session open in interactive mode (open multiple terminals with different user tokens to simulate multiple clients; press `Ctrl+C` to disconnect cleanly).

## 9. Security Precautions

- **Raw tokens vs. stored hashes:** Clients receive a 128-bit URL-safe random token (`crypto.randomBytes(16)`), while DynamoDB stores **only** its SHA-256 digest and verifies it in constant time (`crypto.timingSafeEqual`).
- **Zero token logging:** Neither the `$connect` authorizer, route Lambdas, nor API Gateway stage access logs record query strings, raw tokens, or authorization headers.
- **Least-privilege IAM:** Authorizer has read-only DynamoDB permissions; `echo` receives `execute-api:ManageConnections` scoped strictly to the `prod` stage.
- **No root deployments:** Do not deploy using root credentials. Use a dedicated IAM user or role.
- **No cross-account trust yet:** Account A's reveal-workflow role ARN is not yet finalized in `backend/reveal/`; cross-account `AWS_IAM` resource policies will be added in Milestone 2.

## 10. Cost Considerations

- All Milestone 1 services (`API Gateway WebSockets`, `Lambda`, `DynamoDB PAY_PER_REQUEST`, `CloudWatch Logs`) incur zero idle compute charges when no clients are connected.
- The broader serverless architecture is estimated in [docs/party-architecture.md](../docs/party-architecture.md) at under \$1 for hackathon-scale testing (estimate only, not a billing guarantee). Always configure AWS Budgets alerts (\$10 / \$25 / \$50).

## 11. Known Limitations & Unresolved Dependencies

1. **Account C Region unconfirmed:** Still blank in `docs/integration-contracts.md`.
2. **Non-root IAM identity pending:** Account C currently lacks a dedicated IAM developer user/role.
3. **Account A schema & role pending:** `backend/schema.graphql` and `backend/reveal/` still need to adopt `endpoint` (`wss://...`) and supply `<ACCOUNT_A_ROLE_ARN>`.
4. **`GET /leaderboard` caller auth:** Cross-team alignment needed on whether Unity reads leaderboard via AppSync proxy or direct IAM.

## 12. Next Milestones (Milestone 2+)

- `POST /party` & `GET /leaderboard` Lambda Function URL(s) with `AWS_IAM` auth and Account A resource policy
- `start` and `tap` WebSocket routes, Step Functions Standard 60-second round timer, winner/badge finalization
- `party/unity-package` WebSocket client integration (paired with Chetan)
- Route throttling, CloudWatch alarms, and 12-player load test
