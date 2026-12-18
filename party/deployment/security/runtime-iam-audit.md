# Account C — Runtime IAM Audit (`SecretSanta-<stage>-Party`)

**Source Verified:** Synthesized `party/cdk.out/SecretSanta-sandbox-Party-Realtime.template.json` from `origin/main` (`f273fb5`)  
**Total Runtime IAM Roles:** `11` (`10` Lambda execution roles + `1` Step Functions StateMachine role)  
**Runtime Ceiling Boundary:** Drafted in [runtime-permissions-boundary.json](runtime-permissions-boundary.json) (`SecretSantaPartyRuntimeBoundary`) — required on all `SecretSanta-*-Party-*` roles when deploying under `SecretSantaPartyCfnExecPolicy` (applied via `PermissionsBoundary.of(app).apply(...)` in a future CDK PR).

---

## 1. Per-Function Runtime Permissions

| Role / Handler | Trust Principal | Managed Policy | Inline Actions | Exact Resource Scope | Notes / Tightening Opportunity |
| --- | --- | --- | --- | --- | --- |
| **`AuthorizerFn`** (`authorizer/connect.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `dynamodb:Query` | `PartyStateTable` ARN only | **Strict least privilege.** Read-only `GetItem` (party `META`) + `Query` (`PLAYER#*`); zero writes, zero `Leaderboard` access. |
| **`ConnectFn`** (`websocket/connect.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `Query`, `PutItem`, `UpdateItem`, `DeleteItem`, `ConditionCheckItem`; `execute-api:ManageConnections` | `PartyStateTable` ARN; `execute-api:ap-south-1:<acct>:<apiId>/prod/*/@connections/*` | All 6 DynamoDB actions used (`TransactWriteCommand` Put `CONN#` + Update `PLAYER#` + Delete old `CONN#`; `ConditionCheckItem` optional if removed; `@connections` used for `deleteConnection` & `lobby` broadcast). |
| **`DisconnectFn`** (`websocket/disconnect.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `Query`, `DeleteItem`, `UpdateItem`; `execute-api:ManageConnections` | `PartyStateTable` ARN; WebSocket `prod/@connections/*` | Clean. Reads `CONN#`, deletes `CONN#`, conditionally clears `PLAYER#`, queries `PLAYER#*` for `lobby` broadcast. |
| **`EchoFn`** (`websocket/echo.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `DeleteItem`, `UpdateItem`; `execute-api:ManageConnections` | `PartyStateTable` ARN; WebSocket `prod/@connections/*` | Clean. No `Query`, no `PutItem`, no `Leaderboard` access. |
| **`SyncFn`** (`websocket/sync.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `Query`, `DeleteItem`, `UpdateItem`; `execute-api:ManageConnections` | `PartyStateTable` ARN; WebSocket `prod/@connections/*` | Clean. Reads state + `PLAYER#*` and pushes direct sync response. *(Note: `PutItem` not granted.)* |
| **`StartFn`** (`websocket/start.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `Query`, `UpdateItem`, `DeleteItem`; `execute-api:ManageConnections`; `states:StartExecution` | `PartyStateTable` ARN; `prod/@connections/*`; **`RoundTimerStateMachine` ARN** | Clean. `states:StartExecution` scoped to single state machine ARN. |
| **`TapFn`** (`websocket/tap.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `Query`, `UpdateItem`, `DeleteItem`; `execute-api:ManageConnections` | `PartyStateTable` ARN; WebSocket `prod/@connections/*` | Clean. Atomic `ADD` + conditional `lastBroadcastAtMs` + throttled `progress` broadcast. |
| **`FinalizeFn`** (`game/finalize.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `PartyState`: `GetItem`, `Query`, `UpdateItem`, `DeleteItem`; `Leaderboard`: `PutItem`; `execute-api:ManageConnections` | `PartyStateTable` ARN; `LeaderboardTable` ARN; `prod/@connections/*` | **Only** handler with write access to `LeaderboardTable` (`PutItem` only, never `Scan` or `DeleteItem`). |
| **`CreatePartyFn`** (`api/create-party.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | `dynamodb:GetItem`, `Query`, `PutItem`, `UpdateItem`, `ConditionCheckItem` | `PartyStateTable` ARN only | Zero `ManageConnections`, zero `StepFunctions`, zero `Leaderboard` access. |
| **`LeaderboardFn`** (`api/get-leaderboard.ts`) | `lambda.amazonaws.com` | `AWSLambdaBasicExecutionRole` | **`dynamodb:Query` only** | **`LeaderboardTable` ARN only** | **Zero** access to `PartyStateTable` or token hashes. |
| **`RoundTimerStateMachine`** | `states.amazonaws.com` (`aws:SourceArn` condition) | None | `lambda:InvokeFunction` (`RoundTimerFinalizeFn` + `:*`); `logs:CreateLogDelivery`, `GetLogDelivery`, `UpdateLogDelivery`, `DeleteLogDelivery`, `ListLogDeliveries`, `PutResourcePolicy`, `DescribeResourcePolicies`, `DescribeLogGroups` | Lambda invokes scoped to `FinalizeFn`; Logs delivery actions scoped to `*` | **AWS Platform Constraint:** Step Functions vended log delivery permissions require `Resource: "*"` per AWS Step Functions / CloudWatch Logs design (`includeExecutionData: false`). |

---

## 2. Security Verification Summary
- **Zero `dynamodb:Scan` or `dynamodb:BatchWriteItem`** permissions on any role.
- **Zero wildcard `Principal: "*"`** permissions anywhere in CloudFormation.
- **Zero cross-table leaks:** Only `FinalizeFn` (`PutItem`) and `LeaderboardFn` (`Query`) can touch `LeaderboardTable`; neither `AuthorizerFn` nor `LeaderboardFn` has write access to `PartyState`.
- **Minor CDK observation:** Each Lambda role attaches `AWSLambdaBasicExecutionRole` (which permits `logs:CreateLogGroup` / `CreateLogStream` / `PutLogEvents`), while explicit `LogGroup`s are already created by CDK with `7d`/`30d` retention. Acceptable AWS CDK standard pattern.
