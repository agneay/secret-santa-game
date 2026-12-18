# Unity Live Reveal Party Integration Contract (`party/`)

**Owner:** Prasanna (Account C) · **Consumer:** Chetan (Unity Client, Account B)  
**Status:** Milestone 2 contract (derived directly from implemented handlers in `party/lambda/`)

---

## 1. Prerequisites & Ticket Retrieval

Before connecting to the party WebSocket:
1. Account A's reveal workflow calls `POST /party` (Account C) and writes one `PartyTicket` per player via AppSync `openParty`.
2. Unity reads only its own ticket using AppSync `myPartyTicket(groupId)`:
   ```json
   {
     "groupId": "g-123",
     "userId": "u-1",
     "gameSessionId": "pty-a1b2c3d4e5f67890",
     "endpoint": "wss://<api-id>.execute-api.<region>.amazonaws.com/prod",
     "playerSessionId": "<raw 128-bit URL-safe join token>"
   }
   ```
   *(Note: requires Account A PR #10 `backend/party-ticket-endpoint` merged so `PartyTicket` carries `endpoint` instead of `ip`/`port`.)*

---

## 2. WebSocket Endpoint & Connection Format

- **Endpoint format:** `wss://<api-id>.execute-api.<region>.amazonaws.com/prod`
- **Connection URL:**
  ```text
  wss://<api-id>.execute-api.<region>.amazonaws.com/prod?party=<gameSessionId>&token=<playerSessionId>
  ```
- **Authentication:** API Gateway WebSocket `REQUEST` authorizer validates `party` and `token` query parameters on `$connect` using constant-time SHA-256 hash verification. Missing/expired/invalid tokens are rejected at handshake (`403` / `401`).
- **Never log** the full connection URL or `playerSessionId` in client telemetry or console logs.
- **Library guidance:** Use a WebSocket package supporting both WebGL (browser `WebSocket`) and Android (e.g., `NativeWebSocket`).

---

## 3. Client → Server Messages

All client frames must be valid JSON objects `<= 1024` bytes (`MAX_WS_PAYLOAD_BYTES`) with `"action"`.

### 3.1 Initial & Reconnect Sync (`action: "sync"`)
Because API Gateway cannot push frames to a socket while `$connect` is still completing the handshake, clients **must send `sync` immediately inside `onOpen`** and again after every reconnect. The server replies directly to the caller with:
- Current `lobby` frame, and
- If a round is `RUNNING`, the active `countdown` + `progress` frames (or `results` if the last round is `COMPLETED`).

```json
{ "action": "sync" }
```

### 3.2 Start Round (`action: "start"`)
Allowed when party status is `LOBBY` (or `COMPLETED` to play another round) and at least **2** players are `CONNECTED`. Starting from `COMPLETED` resets all player `score`, `lastSeq`, `lastTapAtMs`, and `badges`, increments `round`, and starts a fresh 5 s countdown + 60 s round. Any connected player in the party may send this.
```json
{ "action": "start" }
```

### 3.3 Tap Batch (`action: "tap"`)
Batch player taps locally every **250 ms** rather than sending one WebSocket frame per tap.
- `n`: positive integer (`1..1000`). Server enforces `max 6` taps per message and a continuous server-side token bucket (`24 taps/sec`, capacity `6` taps, `<= 1440` taps per 60 s round). Jittery 250 ms Wi-Fi batches succeed whenever tokens remain; empty-bucket spam floods receive `RATE_LIMITED` cleanly without awarding extra taps. Fractional, `<= 0`, or non-numeric values are rejected.
- `seq`: strictly increasing positive integer (`1, 2, 3, ...`) within each round (`lastSeq` resets when starting a new round from `COMPLETED`). Replayed or out-of-order sequence numbers (`seq <= lastSeq`) are rejected.

```json
{ "action": "tap", "n": 5, "seq": 12 }
```

### 3.4 Development Echo (`action: "echo"`)
Available for connectivity verification only:
```json
{ "action": "echo", "message": "ping" }
```

---

## 4. Server → Client Messages

### 4.1 Lobby Update (`type: "lobby"`)
Broadcast to connected players on `$connect` and `$disconnect`:
```json
{
  "type": "lobby",
  "players": [
    { "userId": "u-1", "connected": true },
    { "userId": "u-2", "connected": false }
  ]
}
```

### 4.2 Countdown / Start (`type: "countdown"`)
Broadcast when `start` succeeds. `startsAt` is ~5 seconds after `serverTime`, and `endsAt` is `startsAt + 60 seconds`:
```json
{
  "type": "countdown",
  "round": 1,
  "startsAt": "2026-12-24T20:00:05.000Z",
  "endsAt": "2026-12-24T20:01:05.000Z",
  "serverTime": "2026-12-24T20:00:00.000Z"
}
```
Use `serverTime` to compute local clock skew (`offsetMs = Date.parse(serverTime) - Date.now()`) for displaying the 5 s countdown and 60 s round timer. **The server controls round start/end and winner selection.**

### 4.3 Live Score Progress (`type: "progress"`)
Broadcast at most once every **250 ms** when scores change:
```json
{
  "type": "progress",
  "round": 1,
  "scores": {
    "u-1": 42,
    "u-2": 37
  },
  "serverTime": "2026-12-24T20:00:25.250Z"
}
```

### 4.4 Final Results (`type: "results"`)
Broadcast when the Step Functions 60-second round timer completes finalization (at-least-once delivery on broadcast retries; clients must ignore repeat `results` frames for the same `round`). `entries` are sorted descending by `score`, ties broken ascending by `userId`. `winner` is `null` if all players scored `0`.
```json
{
  "type": "results",
  "round": 1,
  "winner": "u-1",
  "entries": [
    { "userId": "u-1", "score": 140, "badges": ["fast-unwrapper", "participant"] },
    { "userId": "u-2", "score": 115, "badges": ["participant"] }
  ],
  "serverTime": "2026-12-24T20:01:05.120Z"
}
```

### 4.5 Error Frame (`type: "error"`)
```json
{
  "type": "error",
  "code": "ROUND_NOT_STARTED",
  "message": "Countdown is still in progress"
}
```

| Error `code` | Meaning & Client Recovery |
| --- | --- |
| `EMPTY_BODY` / `INVALID_JSON` / `INVALID_MESSAGE` | Malformed client payload; fix serialization |
| `MESSAGE_TOO_LARGE` | Payload exceeded 1024 bytes; trim payload |
| `UNSUPPORTED_ACTION` | Unknown `action`; only `sync`, `start`, `tap`, `echo` exist |
| `NOT_ENOUGH_PLAYERS` | Fewer than 2 connected players; wait in `LOBBY` |
| `ROUND_ALREADY_STARTED` | Round already `RUNNING` or `FINALIZING`; ignore duplicate start click |
| `ROUND_NOT_RUNNING` | `tap` sent when not `RUNNING`; stop tap loop |
| `ROUND_NOT_STARTED` | `tap` sent during 5 s countdown; wait until `startsAt` |
| `ROUND_ENDED` | `tap` sent after `endsAt`; wait for `results` frame |
| `RATE_LIMITED` | Continuous 24 taps/sec bucket exhausted (0 taps awarded); back off to 250 ms batching |
| `INVALID_TAP` / `INVALID_SEQ` | Non-integer or negative `n` / `seq` |
| `DUPLICATE_SEQ` | Sequence already processed; advance `seq` monotonically |
| `TAP_CONFLICT` | Rare concurrent tap update race; retry with next `seq` |
| `TIMER_START_FAILED` | Step Functions timer failed to start; safe to retry `start` from `LOBBY` |
| `FINALIZATION_RETRYABLE` | Round finalization hit a transient failure (`FINALIZING`); await recovery or `sync` |
| `PARTY_EXPIRED` | Session TTL elapsed; return to group lobby |

---

## 5. Client-Side State Transitions, Delivery Guarantees & Reconnection

```text
CONNECTING --($connect + sync)--> LOBBY --(countdown)--> COUNTDOWN --(now >= startsAt)--> RUNNING --(results)--> COMPLETED --(start replay)--> COUNTDOWN
```

- **Reconnection:** Reconnect with exponential backoff (e.g., 1 s, 2 s, 4 s) using the **same** `{ gameSessionId, endpoint, playerSessionId }` ticket. `$connect` atomically replaces the old `connectionId`, closes the superseded socket via `@connections DELETE`, and Unity should immediately send `{"action":"sync"}` to restore current state (`lobby` + active `countdown`/`progress` or `results`). Keep `seq` monotonically increasing within a round (`seq` resets cleanly on a new round started from `COMPLETED`).
- **Results Delivery Guarantee (At-Least-Once / Retryable):** The server commits leaderboard standings (`COMPLETED`) separately from `results` push delivery (`resultsBroadcastAt`). If a push fails partway, Step Functions retries delivering `results` without rewriting scores, and any reconnecting client calling `sync` immediately pulls `results` once `COMPLETED` is persisted. Treat duplicate `results` frames for the same `round` as idempotent in Unity.
- **Heartbeat:** API Gateway WebSocket idle timeout is 10 minutes; a 60-second round with 250 ms tap batches needs no extra heartbeat, though clients idle in lobby for > 5 minutes can send a lightweight `echo` if needed.

---

## 6. Pending Team Decisions

1. **Leaderboard Read Path for Unity (`GET /leaderboard`):** Team must confirm whether Unity calls an AppSync proxy in Account A (`leaderboard(groupId)`) or invokes Account C directly with Cognito Identity Pool IAM credentials.
2. **Badge Rules Sign-Off:** Currently `"fast-unwrapper"` (top scorer(s) > 0), `"speed-demon"` (`score >= 600`), and `"participant"` (`score >= 1`) are **proposed configurable defaults** pending team approval.
