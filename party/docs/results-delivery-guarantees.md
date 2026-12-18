# Live Reveal Party — Results Delivery Guarantees

**Code Scope Inspected:**
- On `origin/main` (`5f7be32`): `party/lambda/game/finalize.ts` (`RUNNING -> FINALIZING -> COMPLETED` followed by `broadcastToParty`), `party/lambda/utils/broadcast.ts`, `party/lambda/websocket/sync.ts`.
- On **PR #15** (`fix/party-finalization-reliability`, open): decoupled `resultsBroadcastAt` + `resultsBroadcastSummary`, `BroadcastIncompleteError` retry trigger, `recordFinalizeFailure` Catch, and strict `round` + `endsAt` conditional locks.

---

## 1. Exact Delivery Guarantee Classification

The architecture provides:

> **Retryable At-Least-Once WebSocket Push + Idempotent Client Pull Reconciliation (`sync`)**

It does **not** guarantee exactly-once WebSocket push delivery (which is infeasible over stateless API Gateway WebSocket `@connections` without per-player server delivery acks), nor can a transient push failure guarantee zero duplicate `results` frames during retries.

Instead:
1. **Leaderboard & Score Completion (`COMPLETED`)** commits atomically and deterministically in DynamoDB *before* broadcasting (`finalizePartyRound`).
2. **Push Delivery Tracking (`resultsBroadcastAt`, PR #15)** records completion *only* when `broadcastToParty` finishes with `summary.failed === 0`.
3. **Fallback Client Pull (`sync`)** guarantees any connected or reconnecting client calling `{"action":"sync"}` retrieves authoritative `results` from DynamoDB once `META.status === "COMPLETED"` — even if all pushed frames failed.

---

## 2. Detailed Answers to Delivery Edge-Case Questions

1. **What happens when Player 1 receives `results` cleanly, while Player 2's Management API call throws a transient error?**
   - In `broadcastToParty` ([party/lambda/utils/broadcast.ts](../../lambda/utils/broadcast.ts)), errors are isolated per connection: Player 1 increments `sent`, Player 2 increments `failed` (`summary.failed = 1`), and all remaining players still receive the attempt.
   - *(On `origin/main` without PR #15)*: `finalize.ts` ignored `summary.failed > 0`, returned `COMPLETED`, and did not retry.
   - *(With PR #15)*: Because `summary.failed > 0`, `resultsBroadcastAt` stays unset and `finalizePartyRound` throws `BroadcastIncompleteError`, triggering Step Functions retry of Phase 2 (`results` broadcast) without touching `Leaderboard`.

2. **What happens if Lambda (`FinalizeFn`) times out after sending to some sockets?**
   - `recordBroadcastDelivered` has **not** run, so `resultsBroadcastAt` stays unset (`COMPLETED` and `Leaderboard` are already persisted).
   - Step Functions retries `FinalizeRound`: Attempt 2 sees `status === 'COMPLETED'`, skips all `Leaderboard` writes (`PutCommand` count `0`), re-broadcasts `results`, and commits `resultsBroadcastAt`.

3. **Can a retry send duplicate `results` to already successful sockets?**
   - **Yes.** Because delivery tracking (`resultsBroadcastAt`) is party-wide rather than per-connection, both a Step Functions retry after partial failure and a narrow concurrent-recovery race between `COMPLETED` and `recordBroadcastDelivered` can deliver a second `results` JSON frame (`{ type: "results", round, entries, winner, serverTime }`) to a socket that already received it.
   - **Client Requirement:** Unity must deduplicate `results` by `(round)` idempotently.

4. **Can `resultsBroadcastAt` be recorded before all intended delivery attempts finish?**
   - **No (with PR #15).** `await broadcastToParty(...)` awaits all worker pool promises (`Promise.all`) before checking `summary.failed > 0` and only then invoking `recordBroadcastDelivered`.

5. **What happens when a player disconnects cleanly or drops (`GoneException`) before or during `results` broadcast?**
   - `broadcastToParty` catches `GoneException` (`outcome === 'gone'`), increments `summary.gone` (NOT `summary.failed`), and invokes `cleanupStaleConnection` to delete the dead `CONN#` record while conditionally marking `PLAYER#` `DISCONNECTED` only if `connectionId` still matches.
   - If the player later reconnects and sends `{"action":"sync"}`, [party/lambda/websocket/sync.ts](../../lambda/websocket/sync.ts) returns `lobby` + `results` directly from DynamoDB.

6. **Does `sync` recover the correct completed round cleanly?**
   - **Yes.** `sync` performs `ConsistentRead: true` on `PARTY#<partyId>|META` and `queryPartyPlayers`, sees `status === 'COMPLETED'`, computes sorted `entries` via `calculatePartyResults`, uses `meta.round ?? 1` and `meta.winnerId ?? ranked.winner`, and replies with `{ type: "results", round, entries, winner }`.

7. **Can old round `results` be delivered as the current round's results?**
   - *(On `origin/main` without PR #15)*: **Yes (Audit Finding H-1)** — `finalize.ts` did not validate `event.round` vs `meta.round`.
   - *(With PR #15)*: **No.** `finalizePartyRound` checks `meta.round === event.round && meta.endsAt === event.endsAt` on read AND in every conditional DynamoDB update (`SKIPPED_STALE_ROUND`). On replay (`COMPLETED -> RUNNING`), `start.ts` atomically clears `winnerId`, `finalizedAt`, `resultsBroadcastAt`, and resets player `score = 0` / `badges` inside a single `TransactWriteCommand` before Round 2 starts.
