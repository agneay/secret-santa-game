# Account C — Live AWS Recovery & Gameplay Validation Plan

**Target Environment:** `stage=sandbox`, AWS Account `670163018229`, Region `ap-south-1`  
**Safety Status:** **PLAN ONLY — NOT EXECUTED.** Zero AWS resources are deployed; zero live tests have run (`Actual Output: PENDING — NOT EXECUTED`).  
**Branch / PR Status:** H-1, M-1, and M-2 reliability hardening (PR #15, commit `5c900b4`) is **MERGED** on `origin/main` (`f273fb5`). Merge PR #17 (`chore/party-deployment-readiness`) and the separate `chore/account-c-region-ap-south-1` PR before deploying `sandbox` and executing these tests.

---

## 1. Test Boundary: Locally Verified vs. Requires Live AWS

| Verification Layer | Current Status | Coverage Scope |
| --- | --- | --- |
| **Local Unit & Mocked Integration** (`npm test`) | **Validated locally** (`11` test files, `70` tests passed on `origin/main` `f273fb5` + PR #17 branch) | Token hashing, HTTP validation, `createInMemoryDdb` conditional writes/transactions, mocked SDK error paths. *Not a substitute for real AWS services.* |
| **CDK Template Assertions** (`cdk synth --strict -c region=ap-south-1`) | **Validated locally** | CloudFormation resource types, least-privilege IAM actions, `AWS_IAM` Function URLs, Step Functions ASL `Wait` / `Catch` / `Retry`, zero GameLift/EC2. |
| **Live AWS Sandbox Scenarios (A–S below)** | **PENDING — NOT EXECUTED (Requires Deployed Sandbox Stack)** | Real DynamoDB `ConditionExpression` syntax/reserved-word checks, real API Gateway `$connect` `REQUEST` authorizer & `@connections` `GoneException`, real Step Functions `TimestampPath` wait & retries, real cross-account SigV4 Function URL calls. |

---

## 2. Live Test Safety & Hygiene Rules

- Deploy **only** `stage=sandbox` (`RemovalPolicy.DESTROY`, `DeletionProtectionEnabled: false`, `7-day` CloudWatch log retention).
- Use strictly **synthetic IDs** (`groupId: "g-live-val-<case>"`, `userId: "u-test-1"`, `"u-test-2"`, etc.) — never real user PII or production tokens.
- Never log raw `playerSessionId` tokens in screenshots, shell transcripts, or CloudWatch alarms.
- Clean up synthetic test records (`GROUP#`, `PARTY#`, `CONN#`, `Leaderboard`) after each scenario, or tear down the sandbox (`cdk destroy` only when authorized).
- Estimated variable cost for running Scenarios **A–S** in sandbox: low single-digit cents (well under `$0.10` if clean 60 s rounds run cleanly; verify exact charges via Cost Explorer & the `$10` AWS Budget).

---

## 3. Reproducible Live AWS Validation Matrix (Scenarios A–S)

> For every test below: **Actual Output** is currently **`PENDING — NOT DEPLOYED / NOT EXECUTED`**.

### Scenario A — Party Creation (`POST /party`, SigV4 IAM)
- **Request / Action:** Invoke `CreatePartyUrl` with SigV4 (`POST /party`) body `{"groupId":"g-live-a","playerIds":["u-test-1","u-test-2"]}`.
- **Expected Response:** HTTP `201` `{ gameSessionId, endpoint: "wss://.../prod", expiresAt, playerSessionIds: { "u-test-1": "<token>", "u-test-2": "<token>" } }`; distinct 128-bit tokens. Retrying immediately before anyone connects returns same `gameSessionId` with regenerated tokens.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `CreatePartyFnLogs` shows party created without logging raw tokens.
- **DynamoDB State to Verify:** `PartyState` contains `GROUP#g-live-a|ACTIVE`, `PARTY#<id>|META` (`status: "LOBBY"`, `round: 1`, TTL `expiresAt`), and 2 `PLAYER#` items with `tokenHash` (never plaintext `token`).
- **Cleanup:** Delete `GROUP#`, `PARTY#`, and `PLAYER#` items after test (or retain for Scenario B).

### Scenario B — Join-Token Authentication (`$connect` Authorizer)
- **Request / Action:** Connect via `scripts/websocket-client.ts` with (1) missing `token`, (2) wrong `token`, (3) valid `?party=<id>&token=<t1>`.
- **Expected Response:** Cases (1) and (2) fail handshake (`401`/`403` Unauthorized); Case (3) upgrades cleanly (`101 Switching Protocols` / `OPEN`).
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `AuthorizerFnLogs` (`Deny` / `Allow`) and `PartyWebSocketAccessLogs` verify **zero query strings / tokens logged**.
- **DynamoDB State to Verify:** `PLAYER#u-test-1` has `connectionStatus: "CONNECTED"`, `CONN#<connId>` exists; failed attempts leave zero `CONN#` items.
- **Cleanup:** Close client cleanly (`$disconnect`).

### Scenario C — Initial Connect & Sync (`$connect` + `sync`)
- **Request / Action:** Immediately upon `onOpen`, `u-test-1` sends `{"action":"sync"}`. Connect `u-test-2` and send `{"action":"sync"}`.
- **Expected Response:** `u-test-1` receives `{"type":"lobby","players":[{"userId":"u-test-1","connected":true},{"userId":"u-test-2","connected":false}]}` initially; when `u-test-2` connects, `u-test-1` receives broadcast `lobby` (`u-test-2: true`) and `u-test-2` receives full `lobby` via `sync`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `ConnectFnLogs`, `SyncFnLogs`.
- **DynamoDB State to Verify:** Both `PLAYER#` records `CONNECTED` with distinct `connectionId`s.
- **Cleanup:** Close clients or reuse in Scenario D.

### Scenario D — Same-Player Reconnect & Old Socket Replacement
- **Request / Action:** While `u-test-1` is open on `conn-A`, open a second WebSocket `conn-B` with the same `u-test-1` ticket, send `{"action":"sync"}` on `conn-B`, then attempt `{"action":"echo"}` on `conn-A` (if still closing).
- **Expected Response:** `conn-B` connects (`CONNECTED`); `conn-A` is closed via `@connections DELETE` (`1000`/closed); `conn-B` stays active; `PLAYER#u-test-1.connectionId === conn-B`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `ConnectFnLogs` shows atomic replacement; zero errors if `conn-A` already closed.
- **DynamoDB State to Verify:** Only `CONN#<conn-B>` exists; `CONN#<conn-A>` is deleted.
- **Cleanup:** Close `conn-B`.

### Scenario E — Minimum Player & Duplicate-Start Protection (`start` Auth & State Guards)
- **Request / Action:** (1) With only `u-test-1` connected, send `{"action":"start"}`. (2) Connect `u-test-2` and send two rapid `{"action":"start"}` frames.
- **Expected Response:** (1) Error frame `NOT_ENOUGH_PLAYERS`; (2) First `start` succeeds and broadcasts `countdown` (`round: 1`, `endsAt = startsAt + 60s`); second `start` returns error frame `ROUND_ALREADY_STARTED`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `StartFnLogs` shows Step Functions `StartExecution` invoked once (`party-<id>-r1`).
- **DynamoDB State to Verify:** `META` transitions atomically `LOBBY -> RUNNING` (`round: 1`, `startsAt`, `endsAt`, `timerExecutionArn` stored).
- **Cleanup:** Let round finish or test taps in Scenario F.

### Scenario F — Tap Timing Window, Score Accumulation & 250 ms Throttle (`tap`)
- **Request / Action:** Send `{"action":"tap","n":4,"seq":1}` during 5 s countdown (pre-`startsAt`), then valid `seq: 2..N` batches every 250 ms during `RUNNING`, then `seq: N+1` after `endsAt`.
- **Expected Response:** Pre-`startsAt` -> `ROUND_NOT_STARTED`; during `RUNNING` -> atomic score increments and throttled `progress` broadcasts (`>= 250 ms` spacing); post-`endsAt` -> `ROUND_ENDED` / `ROUND_NOT_RUNNING`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `TapFnLogs` (`ws_tap_accepted` events, zero token leakage).
- **DynamoDB State to Verify:** `PLAYER#` `score` equals sum of server-capped `taps`, `lastSeq` matches highest accepted `seq`, `lastTapAtMs` set.
- **Cleanup:** Wait for Step Functions finalization.

### Scenario G — Replay `seq`, Fractional/Invalid Values, & Oversized Payload (`tap` Validation)
- **Request / Action:** Send `{"action":"tap","n":5,"seq":2}` again after `seq: 2` succeeded; send `n: 1.5`; send `n: -1`; send valid JSON `> 1024` bytes.
- **Expected Response:** Error frames returned via Management API: `DUPLICATE_SEQ`, `INVALID_TAP`, `INVALID_TAP`, `MESSAGE_TOO_LARGE` respectively, leaving player `score` unchanged.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `TapFnLogs` / `EchoFnLogs` show structured errors without logging oversized/raw payloads cleanly.
- **DynamoDB State to Verify:** `PLAYER#` `score` and `lastSeq` unchanged.
- **Cleanup:** Wait for round completion.

### Scenario H — Concurrent `tap` Concurrency & Rapid Wi-Fi Batch Capping (`< 150 ms`)
- **Request / Action:** Send `{"action":"tap","n":6,"seq":10}` and 60 ms later send `{"action":"tap","n":6,"seq":11}` concurrently over the open socket.
- **Expected Response:** First batch accepted; second rapid batch is **not** dropped as rate-limited — instead server applies `min(n, 6, ceil(elapsedSec * 24))` (`>= 1`) or returns `TAP_CONFLICT` if parallel `lastTapAtMs` guard collides, without inflating `score`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `TapFnLogs` confirms capped delta matches `PLAYER#.score` increment.
- **DynamoDB State to Verify:** Exact `PLAYER#` `score` consistency and `lastSeq === 11` (when both succeed).
- **Cleanup:** Wait for round completion.

### Scenario I — Real 60-Second Step Functions Timer & Natural Completion (`RoundTimer`)
- **Request / Action:** Start Round 1 with `u-test-1` (`score = 20`) and `u-test-2` (`score = 5`), wait ~65 seconds without manual Finalize calls.
- **Expected Response:** `RoundTimer` wakes at `endsAt` (`WaitUntilEndsAt`), invokes `FinalizeFn`, transitions `RUNNING -> FINALIZING -> COMPLETED`, writes `Leaderboard` (`entries` sorted descending, badges `"fast-unwrapper"` / `"participant"`), and broadcasts `results` to both sockets.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `RoundTimerTimerLogs`, `FinalizeFnLogs`.
- **DynamoDB State to Verify:** `META.status === "COMPLETED"`, `META.resultsBroadcastAt` set, `META.winnerId === "u-test-1"`, `Leaderboard` has 2 rows matching final round scores.
- **Cleanup:** Delete synthetic records or proceed to Scenario J.

### Scenario J — Multi-Round Replay Reset (`COMPLETED -> RUNNING`, Round 2)
- **Request / Action:** On completed Round 1 party, `u-test-1` sends `{"action":"start"}` to start Round 2. Connect/sync both players.
- **Expected Response:** `countdown` broadcast carries `round: 2`; players start Round 2 with `score: 0` cleanly; stale Round 1 `winnerId`, `finalizedAt`, and `resultsBroadcastAt` are cleared.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `StartFnLogs` starts execution `party-<id>-r2`.
- **DynamoDB State to Verify:** `META.round === 2`, `status === "RUNNING"`, old `winnerId`/`finalizedAt`/`resultsBroadcastAt` removed; `PLAYER#` `score === 0`, `lastSeq === 0`, `badges === []`.
- **Cleanup:** Wait for Round 2 natural completion or cancel execution before Scenario K.

### Scenario K — Stale Round 1 Timer Execution During Running Round 2 (H-1)
- **Request / Action:** While Round 2 is `RUNNING` (Scenario J), invoke `FinalizeFn` directly with Round 1's payload `{"partyId":"<id>","round":1,"endsAt":"<r1EndsAt>"}`.
- **Expected Response:** `FinalizeFn` returns `{"status":"SKIPPED_STALE_ROUND","partyId":"<id>","round":1}`. Clients receive zero early `results` for Round 2.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `FinalizeFnLogs` logs stale round skip (`round: 1` vs current `2`).
- **DynamoDB State to Verify:** `PartyState` `META` remains `status: "RUNNING"`, `round: 2`, untouched Round 2 scores.
- **Cleanup:** Let Round 2 finish cleanly.

### Scenario L — `FINALIZING` Recovery After Controlled Transient Write Failure (M-1)
- **Request / Action:** Temporarily configure `FinalizeFn` `LEADERBOARD_TABLE=NonExistent-Test` in sandbox for one invoke after Round 1 `endsAt` passes; verify `FinalizeFn` throws during `FINALIZING`, then restore valid `LEADERBOARD_TABLE` and re-invoke `FinalizeFn` with `{ partyId, round: 1, endsAt }`.
- **Expected Response:** Failed run leaves `META.status = "FINALIZING"`, zero `Leaderboard` items. Restored run transitions `FINALIZING -> COMPLETED`, writes `Leaderboard` once, clears `finalizeError`/`finalizeFailedAt`, and broadcasts `results`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `FinalizeFnLogs` records Phase 1 failure then successful recovery.
- **DynamoDB State to Verify:** `Leaderboard` has exact single set of entries (no double score/badges).
- **Cleanup:** Immediately restore valid `LEADERBOARD_TABLE` env var after failure check.

### Scenario M — Step Functions `Catch` Path & `RecordFinalizeFailure` Validation (M-1)
- **Request / Action:** Run a real `RoundTimer` execution with `LEADERBOARD_TABLE=NonExistent-Catch` through retry exhaustion (~2 min), observe `FinalizationFailed`, restore `LEADERBOARD_TABLE`, test stale `record_failure` invoke (`round: 0`), then recover `{ partyId, round: 1, endsAt }`.
- **Expected Response:** Execution terminates in `FinalizationExhausted`; `META` retains `status: "FINALIZING"`, `finalizeError`, `finalizeFailedAt`; active clients receive `{"type":"error","code":"FINALIZATION_RETRYABLE"}`; stale `record_failure` returns `SKIPPED_STALE_ROUND`; restored finalize finishes `COMPLETED`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `RoundTimerTimerLogs` shows retries -> `Catch` -> `RecordFinalizeFailure` -> `Fail`.
- **DynamoDB State to Verify:** `finalizeError` & `finalizeFailedAt` populated on fail, then cleared on recovery.
- **Cleanup:** Restore `LEADERBOARD_TABLE` immediately.

### Scenario N — Duplicate Finalize Execution Idempotency
- **Request / Action:** After `COMPLETED` and `resultsBroadcastAt` are recorded, invoke `FinalizeFn` two more times concurrently with `{ partyId, round: 1, endsAt }`.
- **Expected Response:** Both calls return `ALREADY_COMPLETED` with zero extra `results` broadcasts and zero extra `Leaderboard` writes.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `FinalizeFnLogs` confirms no broadcast or `Leaderboard` write occurred.
- **DynamoDB State to Verify:** `Leaderboard.updatedAt` and `META.resultsBroadcastAt` unchanged.
- **Cleanup:** None extra required.

### Scenario O — Partial / Failed `results` Broadcast & Retry Without Double Leaderboard Write (M-2)
- **Request / Action:** Set `FinalizeFn` `WEBSOCKET_CALLBACK_URL=https://invalid.local/prod` (keeping `LEADERBOARD_TABLE` valid) on sandbox, run round to `COMPLETED` (Step Functions throws `BroadcastIncompleteError`), restore valid `WEBSOCKET_CALLBACK_URL`, and let retry / manual re-invoke run.
- **Expected Response:** First run sets `META.status = "COMPLETED"` & writes `Leaderboard`, leaves `resultsBroadcastAt` unset; restored attempt re-broadcasts `results` cleanly and stamps `resultsBroadcastAt` without modifying `Leaderboard`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `FinalizeFnLogs` shows `resultsBroadcastSummary.failed > 0` initially, then `failed: 0`.
- **DynamoDB State to Verify:** `Leaderboard` timestamps (`updatedAt`) stay identical before vs. after broadcast retry.
- **Cleanup:** Immediately restore real `WEBSOCKET_CALLBACK_URL`.

### Scenario P — Client Disconnect During Broadcast & `sync` Results Recovery
- **Request / Action:** Disconnect `u-test-2` ungracefully before `endsAt`, wait for `COMPLETED`, inspect `results` delivery on `u-test-1`, then reconnect `u-test-2` and send `{"action":"sync"}`.
- **Expected Response:** `u-test-1` gets `results`; dead `u-test-2` socket triggers `GoneException` cleanup (`summary.gone = 1`, NOT `summary.failed`); reconnected `u-test-2` receives `lobby` + authoritative `results` via `sync`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `FinalizeFnLogs` / `SyncFnLogs`.
- **DynamoDB State to Verify:** Stale `CONN#` deleted cleanly without disconnecting newly reconnected `conn-B`.
- **Cleanup:** Close both clients cleanly.

### Scenario Q — `GoneException` Cleanup Preservation Against Newer Connection
- **Request / Action:** Force or race stale `CONN#old` delivery while `PLAYER#` already holds `CONN#new` (or verify `cleanupStaleConnection` during rapid reconnect while broadcast runs).
- **Expected Response:** `CONN#old` is deleted, while `PLAYER#.connectionStatus` remains `"CONNECTED"` and `connectionId === conn-new`.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `Broadcast`/`Disconnect` logs confirm no clobbering of active connection.
- **DynamoDB State to Verify:** `PLAYER#` points strictly to `conn-new`.
- **Cleanup:** Close `conn-new`.

### Scenario R — Leaderboard Query & Cursor Pagination (`GET /leaderboard`, SigV4 IAM)
- **Request / Action:** Seed or complete 1 party with >= 3 players, invoke `LeaderboardUrl` (`GET /leaderboard?groupId=g-live-r&limit=2`), then call again with `&nextToken=<cursor>`.
- **Expected Response:** Deterministic descending `score` order (`userId` ascending tie-break), clean `nextToken` cursor returning remaining item with zero duplicates/drops, zero tokens/connectionIds in response.
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED`.
- **CloudWatch Logs to Verify:** `LeaderboardFnLogs` logs read summary cleanly without token fields.
- **DynamoDB State to Verify:** Matches `Leaderboard` table items for `groupId`.
- **Cleanup:** Delete synthetic `Leaderboard` items.

### Scenario S — Cross-Account AWS_IAM Function URL Policy Verification
- **Request / Action:** Deploy sandbox with `-c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN>`. Test (1) unsigned HTTPS `POST /party` request, (2) unapproved IAM principal request, (3) approved Account A Reveal role SigV4 request.
- **Expected Response:** Cases (1) and (2) fail with HTTP `403 Forbidden` (IAM access denied before reaching Lambda code); Case (3) succeeds (`201 Created`).
- **Actual Output:** `PENDING — NOT DEPLOYED / NOT EXECUTED (Blocked until Account A provides callerRoleArns)`.
- **CloudWatch Logs to Verify:** Unauthorized calls do **not** create invocation logs inside `CreatePartyFnLogs`; authorized calls log normally.
- **DynamoDB State to Verify:** Only authorized Case (3) creates `PartyState` items.
- **Cleanup:** Delete synthetic party records.
