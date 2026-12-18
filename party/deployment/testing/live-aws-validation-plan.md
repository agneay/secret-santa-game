# Account C — Live AWS Recovery Validation Plan

**Target Environment:** `stage=sandbox`, AWS Account `670163018229`, Region `ap-south-1`  
**Safety Status:** **PLAN ONLY — NOT EXECUTED.** No AWS stacks or test items exist yet.  
**Branch / PR Dependency:** Tests **A–D** validate H-1, M-1, and M-2 behavior implemented in open **PR #15** (`fix/party-finalization-reliability`). Merge PR #15 (and the separate `ap-south-1` region PR) before deploying `sandbox` and executing these live tests.

---

## 1. Test Boundary: Already Validated Locally vs. Requires Live AWS

| Verification Layer | Status on `origin/main` / PR #15 | Coverage Scope |
| --- | --- | --- |
| **Local Unit & Mocked Integration** (`npm test`) | **Validated locally** (`54` tests on `main` `5f7be32`; `70` tests on PR #15 `e0e36a5`) | Pure logic, token hashing, HTTP validation, `createInMemoryDdb` conditional writes, mocked SDK errors. *Not equivalent to real AWS DynamoDB/API Gateway/Step Functions.* |
| **CDK Template Assertions** (`cdk synth --strict`) | **Validated locally** | CloudFormation types, IAM actions, `AWS_IAM` Function URLs, Step Functions ASL structure, zero GameLift/EC2. |
| **Live AWS Sandbox Tests (A–E below)** | **NOT EXECUTED (Requires Deployed Sandbox Stack)** | Real DynamoDB conditional expressions/attribute names, real Step Functions `Wait` + `Catch` + `TimestampPath`, real API Gateway `@connections` & `GoneException`, real Lambda IAM permissions. |

---

## 2. Live Test Safety Rules

- Deploy **only** `stage=sandbox` (`RemovalPolicy.DESTROY`, `DeletionProtection: false`, `7-day` logs).
- Use strictly **synthetic IDs** (`groupId: "g-live-val-<run>"`, `userId: "u-test-1"`, `"u-test-2"`). Zero real player data.
- Never share sandbox test credentials/tokens; delete synthetic records cleanly after each test (`aws dynamodb delete-item`) and destroy sandbox when finished (`cdk destroy` only when ready).
- Expected variable cost for running Scenarios A–E: **under `$0.05` total** (a handful of DynamoDB calls, Step Functions transitions, and WebSocket messages; exact charges depend on actual retries/timeouts).

---

## 3. Reproducible Live Test Matrix

### Test A — Stale-Round Timer Protection (H-1)
- **Prerequisites:** PR #15 deployed to `sandbox`; 2 WebSocket test clients (`scripts/websocket-client.ts`) for `u-test-1` and `u-test-2`.
- **Procedure:**
  1. Seed party (`scripts/seed-party.ts --group g-live-val-a --users "u-test-1,u-test-2" --write-aws ...`).
  2. Connect both clients and send `{"action":"sync"}`, then `u-test-1` sends `{"action":"start"}` (Round `1`). Save Round 1 `endsAt` from `countdown` (`r1EndsAt`).
  3. Wait 65s for Round 1 to complete (`status === "COMPLETED"`).
  4. Immediately press `{"action":"start"}` again from `u-test-1` to start Round `2` (Round `2` `RUNNING`).
  5. While Round `2` is `RUNNING`, manually invoke `FinalizeFn` with Round 1 payload (`{"partyId":"<partyId>","round":1,"endsAt":"<r1EndsAt>"}`).
- **Expected Result:**
  - `FinalizeFn` returns `{"status":"SKIPPED_STALE_ROUND","partyId":"...","round":1}`.
  - `PartyState` `META` remains `status: "RUNNING"`, `round: 2`.
  - Connected WebSocket clients do **not** receive Round 2 `results` early.
- **Failure Interpretation:** If Round 2 flips to `FINALIZING` or `COMPLETED`, `#round = :expectedRound AND endsAt = :expectedEndsAt` condition failed on real DynamoDB.
- **Cleanup:** Wait for Round 2 natural completion, then delete `GROUP#`, `PARTY#`, `CONN#`, and `Leaderboard` items (or let 4h TTL expire).

### Test B — `FINALIZING` Recovery After Controlled Transient Failure (M-1)
- **Prerequisites:** Deployed `sandbox` `PartyState`, `Leaderboard`, and `FinalizeFn`.
- **Procedure:**
  1. Seed party `g-live-val-b`, start Round 1, record a tap (`u-test-1: score=5`), let Round 1 run `5s`, then wait until `endsAt` passes (or stop Round 1 early in sandbox? No — wait natural 65s so `nowMs > endsAtEpochMs`!).
  2. Temporarily deny `dynamodb:PutItem` on `Leaderboard` in a *copied sandbox test only* **OR** invoke `FinalizeFn` right after manually setting 1st `Leaderboard` item while forcing a temporary `FINALIZING` pause:
     - **Non-destructive controlled approach:** Put `META.status = "FINALIZING"` only? Even cleaner: temporarily set `FinalizeFn` env `LEADERBOARD_TABLE=NonExistentTable-Test` for 1 invoke (`aws lambda update-function-configuration`), let Round 1's `FinalizeFn` transition `RUNNING -> FINALIZING` (`PutItem` throws `ResourceNotFoundException`), inspect `META` (`status: "FINALIZING"`, `finalizeAttempts >= 1`), restore `LEADERBOARD_TABLE` immediately, and re-invoke `FinalizeFn` with `{ "partyId": "<id>", "round": 1, "endsAt": "<endsAt>" }`.
- **Expected Result:**
  - Failed run leaves `META.status = "FINALIZING"`, zero `Leaderboard` items.
  - Restored re-invocation transitions `FINALIZING -> COMPLETED`, writes `u-test-1` & `u-test-2` once to `Leaderboard`, broadcasts `results` cleanly, and clearing any failure fields.
  - Re-invoking `FinalizeFn` a third time returns `ALREADY_COMPLETED` with unchanged `Leaderboard` scores/badges.
- **Failure Interpretation:** Any `ValidationException` from DynamoDB indicates an expression syntax bug masked by the local JS mock; `score` inflation indicates non-idempotent update.
- **Cleanup:** Restore `LEADERBOARD_TABLE` env var immediately if modified; delete synthetic test records.

### Test C — Step Functions `Catch` Path & Recovery (`RecordFinalizeFailure`) (M-1)
- **Prerequisites:** Same as Test B, running through real Step Functions execution (`RoundTimer`).
- **Procedure:**
  1. Set `FinalizeFn` env `LEADERBOARD_TABLE=NonExistentTable-CatchTest` on `sandbox` before Round 1 timer fires.
  2. Start Round 1 via WebSocket `start`; wait ~`65s + retry backoff (~2m)` until Step Functions execution reaches `FinalizationFailed`.
  3. Inspect `aws stepfunctions describe-execution` and DynamoDB `PartyState` `PARTY#<id>|META`.
  4. Verify WebSocket clients received `{"type":"error","code":"FINALIZATION_RETRYABLE"}`.
  5. Restore valid `LEADERBOARD_TABLE`, attempt `start` from client -> confirm rejected (`ROUND_ALREADY_STARTED` / cannot bypass `FINALIZING`), then invoke `FinalizeFn` with Round 1 `{ partyId, round: 1, endsAt }`, plus invoke `RecordFinalizeFailure` with stale `round: 0` (`SKIPPED_STALE_ROUND` check).
- **Expected Result:**
  - Execution ends in `FAILED` (`FinalizationExhausted`) after `RecordFinalizeFailure`.
  - `META` stays `FINALIZING` with non-empty `finalizeError` & `finalizeFailedAt`.
  - Recovery clears `finalizeError` & `finalizeFailedAt`, moves to `COMPLETED`, and populates `Leaderboard`.
- **Failure Interpretation:** If `Catch` skipped `RecordFinalizeFailure` or `finalizeError` is blank, check ASL `Parameters` mapping (`$.error`, `$.round`, `$.endsAt`).
- **Cleanup:** Restore env var; delete test records.

### Test D — Results Broadcast Retry & `resultsBroadcastAt` Separation (M-2)
- **Prerequisites:** Deployed `sandbox` stack + CloudWatch log inspection.
- **Procedure:**
  1. Point `FinalizeFn` `WEBSOCKET_CALLBACK_URL` temporarily to an unreachable sandbox invalid callback URL (`https://invalid.local/prod`) while keeping `LEADERBOARD_TABLE` valid.
  2. Play Round 1 with `u-test-1` connected. Let Step Functions finish `RUNNING -> COMPLETED` and throw `BroadcastIncompleteError` on Management API call.
  3. Inspect `PartyState` `META`: confirm `status: "COMPLETED"`, `Leaderboard` populated, and **`resultsBroadcastAt` is ABSENT**.
  4. Restore real `WEBSOCKET_CALLBACK_URL`, keep `u-test-1` connected, and re-invoke `FinalizeFn` for `{ partyId, round: 1, endsAt }`.
- **Expected Result:**
  - `u-test-1` receives `results` frame cleanly; `META.resultsBroadcastAt` & `resultsBroadcastSummary` are populated (`failed: 0`); `Leaderboard` `updatedAt` timestamps remain unchanged from step 2 (no rewrite!).
  - Invoking `FinalizeFn` again returns `ALREADY_COMPLETED` with zero additional `results` messages delivered to `u-test-1`.
- **Failure Interpretation:** If `Leaderboard` `updatedAt` changed on step 4, Phase 1 guard (`alreadyCompletedBeforeCall`) regressed.
- **Cleanup:** Restore `WEBSOCKET_CALLBACK_URL`; delete test records.

### Test E — Disconnect, Reconnect, `sync` State Recovery, & `GoneException`
- **Prerequisites:** Two `websocket-client.ts` terminals (`u-test-1`, `u-test-2`).
- **Procedure:**
  1. Connect `u-test-1`, send `sync` -> verify `lobby` shows `[u-test-1: true, u-test-2: false]`.
  2. Connect `u-test-2` (`conn-A`), verify `u-test-1` gets updated `lobby` (`u-test-2: true`). Kill `u-test-2` ungracefully without clean close if testing `GoneException`, or reconnect `u-test-2` with a second terminal (`conn-B`) -> verify `conn-A` closes cleanly via `@connections DELETE`.
  3. Start Round 1, send taps from `u-test-1`, abruptly disconnect `u-test-2` before `endsAt`, wait for `COMPLETED`, then reconnect `u-test-2` and send `{"action":"sync"}`.
- **Expected Result:**
  - On reconnect during `COMPLETED`, `sync` returns `lobby` followed by `results` with accurate final scores and `winner`.
  - No stale `CONN#` items remain in `PartyState` for closed sockets.
- **Cleanup:** Close clients (`Ctrl+C`) and clear synthetic DynamoDB records.
