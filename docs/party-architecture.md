# Party architecture: serverless WebSockets (replaces GameLift)

**Owner:** Prasanna (project C) · **Status:** proposed, 2026-12-17 · **Reviewers:** Prasanna, Chetan, Deeraj, Agneay

## Why we're changing it

The first plan ran the reveal party on Amazon GameLift Realtime. Two things block that:

1. **GameLift isn't available on our projects.** The new AWS experience lists Amazon GameLift
   Servers and GameLift Streams as *not supported* on the free plan **or** the paid plan
   ([supported services](https://docs.aws.amazon.com/accounts/latest/reference/supported-services-sign-up-new.html)).
   The only way in is "Activate advanced AWS features", which takes project C out of the
   managed setup. That's too big a step for a hackathon.
2. **GameLift Realtime doesn't fit WebGL.** Browsers can't open raw TCP/UDP sockets, and the
   Realtime client uses them. A WebGL build needs a WebSocket.

The party is a 60-second tap game for at most 12 players. It doesn't need a game server, so
this design replaces GameLift with **Amazon API Gateway WebSockets, Lambda, DynamoDB and
Step Functions**. All of them are on the free-plan service list, run in browsers, and cost
nothing while nobody is playing.

## The design at a glance

```mermaid
flowchart LR
  subgraph A["Project A (host, Agneay)"]
    WF["Reveal workflow<br/>(Step Functions)"]
    AS["AppSync<br/>openParty / myPartyTicket"]
  end
  subgraph C["Project C (party, Prasanna)"]
    PA["Party API<br/>Lambda function URL, AWS_IAM<br/>POST /party, GET /leaderboard"]
    WS["API Gateway<br/>WebSocket API"]
    AU["Connect authorizer<br/>(Lambda)"]
    RT["Route handlers<br/>(Lambda)"]
    SM["Round timer<br/>(Step Functions)"]
    DB[("DynamoDB<br/>party table")]
    LB[("DynamoDB<br/>leaderboard")]
  end
  P["Players<br/>(WebGL, Android)"]

  WF -- "SigV4, C's Region" --> PA
  PA --> DB
  WF -- "tickets" --> AS
  P -- "myPartyTicket" --> AS
  P -- "wss:// + join token" --> WS
  WS --> AU --> DB
  WS --> RT --> DB
  RT -- "start round" --> SM
  SM -- "finalize" --> RT
  RT -- "broadcast<br/>@connections" --> WS
  RT --> LB
```

| Piece | Service | What it does |
| --- | --- | --- |
| Party API | Lambda function URL (`AWS_IAM`) | `POST /party` creates the party and one join token per player. `GET /leaderboard` reads results. Same auth as today. |
| Real-time channel | API Gateway WebSocket API | Players connect with `wss://`. Works in WebGL and on Android. |
| Join check | Lambda REQUEST authorizer on `$connect` | Accepts a connection only with a valid, unexpired join token for that party. |
| Game logic | Lambda per route: `$connect`, `$disconnect`, `sync`, `start`, `tap` | Server-authoritative: the server keeps the clock and the score. |
| Round timer | Step Functions (Standard) | Waits until the round's end time, then calls the finalize step. No server sits waiting. |
| State | DynamoDB (on-demand) | Party, players, connections and scores. Items expire with a TTL. |
| Results | DynamoDB leaderboard table | Unchanged from the original plan. |

Everything lives in **project C, in Prasanna's selected Region**, built from code in `party/`
(CDK in TypeScript, same as `backend/` and `ai/`).

## Reveal night, end to end

```mermaid
sequenceDiagram
  autonumber
  participant WF as Reveal workflow (A)
  participant PA as Party API (C)
  participant AS as AppSync (A)
  participant P as Player (Unity)
  participant WS as WebSocket API (C)
  participant SM as Round timer (C)

  WF->>PA: POST /party {groupId, playerIds} (SigV4)
  PA-->>WF: {gameSessionId, endpoint, playerSessionIds}
  WF->>AS: openParty(groupId, tickets)
  AS-->>P: onGroupUpdated (status REVEALED)
  P->>AS: myPartyTicket(groupId)
  AS-->>P: {endpoint, gameSessionId, playerSessionId}
  P->>WS: connect wss://…?party=…&token=…
  P->>WS: {"action":"sync"}
  WS-->>P: lobby (who's connected) + active countdown/progress if running
  P->>WS: {"action":"start"}
  WS-->>P: countdown {startsAt, endsAt, serverTime}
  WS->>SM: start timer (wait until endsAt)
  loop every 250 ms for 60 s
    P->>WS: {"action":"tap","n":5,"seq":12}
    WS-->>P: progress {scores} (at most 4 per second)
  end
  SM->>WS: finalize round
  WS-->>P: results {entries, winner}
```

## Contract changes

The shape stays as close to the old one as possible, so Chetan's and Deeraj's code barely moves.
The field names `gameSessionId` and `playerSessionId` stay; only their meaning changes.

**Party API, `POST /party`** (section 2 of the contracts):

```
request:  { "groupId": "g-123", "playerIds": ["u-1", "u-2", "u-3"] }      # unchanged
response: { "gameSessionId": "pty-…",                                      # the party ID
            "endpoint": "wss://abc123.execute-api.<region>.amazonaws.com/prod",
            "expiresAt": "2026-12-24T22:00:00Z",
            "playerSessionIds": { "u-1": "<join token>", "u-2": "<join token>" } }
```

- `ip` and `port` are gone. `endpoint` replaces them.
- Calling it again for the same `groupId` before anyone connects returns the same party with **new**
  tokens; the caller must use the tokens from the latest response.
- `GET /leaderboard` doesn't change.

**GraphQL `PartyTicket`** (section 1): swap `ip: String!` and `port: Int!` for `endpoint: String!`.
`openParty` and `PartyTicketInput` change the same way. Agneay makes this backend change once
this design is approved.

## The WebSocket protocol

`WebSocketUrl` / `PartyTicket.endpoint` is always the bare `wss://<api-id>.execute-api.<region>.amazonaws.com/prod` URL (no query string — Account C uses `ap-south-1`). Clients connect to `<endpoint>?party=<gameSessionId>&token=<playerSessionId>` and send `{"action":"sync"}` right after opening:

```
wss://<api-id>.execute-api.<region>.amazonaws.com/prod?party=<gameSessionId>&token=<playerSessionId>
```

Messages are JSON. API Gateway picks the route from `action`.

| Direction | Message | Notes |
| --- | --- | --- |
| client → server | `{"action":"sync"}` | Sent right after `onOpen` (and after reconnect) to fetch current `lobby` plus `countdown`/`progress` if a round is running, or latest `results` if completed. |
| client → server | `{"action":"start"}` | Allowed when at least 2 players are connected and party is in `LOBBY` or `COMPLETED` (replay). Any player can press it. |
| client → server | `{"action":"tap","n":5,"seq":12}` | Taps since the last message, sent every 250 ms. |
| server → client | `{"type":"lobby","players":[{"userId":"u-1","connected":true}]}` | On every connect and disconnect. |
| server → client | `{"type":"countdown","round":1,"startsAt":"…","endsAt":"…","serverTime":"…"}` | 5-second countdown, then a 60-second round. Clients use `serverTime` to correct their clock. |
| server → client | `{"type":"progress","scores":{"u-1":40,"u-2":35}}` | At most 4 per second, and only when a score changed. |
| server → client | `{"type":"results","round":1,"entries":[…],"winner":"u-1"}` | When the timer fires. |
| server → client | `{"type":"error","code":"ROUND_NOT_RUNNING"}` | Bad or late messages. |

Display names come from the group data the client already has from AppSync, so the party
never stores them.

## Server-authoritative rules

The server owns the clock and the score; the client only reports taps.

- **Time.** `start` sets `startsAt = now + 5 s` and `endsAt = startsAt + 60 s` with a
  conditional write, so two players pressing start at once create one round. Taps outside
  that window are rejected.
- **Score.** Each `tap` handler adds `min(n, 6, ceil(elapsedSec * 24))` (minimum `1` per batch) to the score with an atomic DynamoDB `ADD`.
  That keeps the ~24 taps/second ceiling while accepting jittery mobile/Wi-Fi batches cleanly.
- **Replays.** A message with a `seq` at or below the last one seen is dropped.
- **Broadcasts.** After a score update, the handler broadcasts progress only if the last
  broadcast was more than 250 ms ago (a conditional update on `lastBroadcastAt`).
  With 12 players this stays at about 4 broadcasts a second.
- **End of round.** The Step Functions timer passes `{gameSessionId, partyId, groupId, round, endsAt}`, waits until `endsAt`, verifies `round` + `endsAt` conditionally on every state transition (`RUNNING -> FINALIZING -> COMPLETED`, so stale timers skip safely as `SKIPPED_STALE_ROUND`), freezes scores, writes the leaderboard and badges, and sends `results` (recording `resultsBroadcastAt` separately so failed pushes retry without rewriting leaderboard; if finalization retries exhaust, a `Catch` branch records `finalizeError`/`finalizeFailedAt` on `FINALIZING` for safe recovery). Players can press `start` again for another round.

## Data model (one table, on-demand)

| pk | sk | Attributes |
| --- | --- | --- |
| `GROUP#<groupId>` | `PARTY` | `partyId` of the open party (lets `POST /party` be repeated safely) |
| `PARTY#<partyId>` | `META` | `groupId`, `status` (`LOBBY`, `RUNNING`, `FINALIZING`, `COMPLETED`), `round`, `startsAt`, `endsAt`, `lastBroadcastAtMs`, `resultsBroadcastAt`, `finalizeError`, `finalizeFailedAt`, `expiresAt` |
| `PARTY#<partyId>` | `PLAYER#<userId>` | `tokenHash`, `connectionId`, `score`, `lastSeq` |
| `CONN#<connectionId>` | `META` | `partyId`, `userId` (lets a route handler find its player in one read) |

Every item has an `expiresAt` TTL a few hours after the party, so nothing is left behind.

## Security

- **Party API:** unchanged. `AWS_IAM` function URL; only project A's reveal-workflow role may call it.
- **Join tokens** are 128-bit random values. Only a SHA-256 hash is stored. Each token is bound to
  one player and one party, and expires with the party. A player reads only their own token
  through `myPartyTicket` (owner-only).
- **Tokens travel in the query string.** Browsers can't set headers on a WebSocket. So the stage's
  access-log format must not include the query string, and tokens are short-lived.
- **Reconnects** reuse the same token. A new connection replaces the player's old one, so a
  token can't hold two seats.
- **Abuse limits:** stage throttling on the `tap` route, a 1 KB message size check, and the
  per-message tap cap above.
- No API keys or shared secrets, as everywhere else.

## Unity client (with Chetan)

- Use a WebSocket library that works in both WebGL (through the browser's own `WebSocket`) and
  Android, such as the open-source NativeWebSocket package. The AppSync subscription client
  has the same need, so share one.
- Send taps in 250 ms batches, not one message per tap.
- Render from server `progress` messages; show local taps instantly for feel.
- Reconnect with backoff using the same ticket.

## Cost

Nothing runs while nobody plays: no instances, no fleet to scale down.

| Item | Rough use for one 12-player, 60-second round | Cost |
| --- | --- | --- |
| WebSocket messages | about 2,900 in, about 3,000 out | well under 1 cent |
| Connection minutes | 12 players × about 5 minutes | well under 1 cent |
| Lambda, DynamoDB, Step Functions | a few thousand small calls and writes | well under 1 cent |

The whole hackathon, including load tests, should stay under $1 for project C. Compare that
with about $65 a month for a GameLift instance left running. Set Budgets alerts anyway.

## Alternatives considered

| Option | Verdict |
| --- | --- |
| GameLift Realtime (original plan) | Not available in the new AWS experience on either plan. Also no WebGL support. |
| Activate advanced AWS features on project C to get GameLift | Possible, but a big change to Prasanna's project for one feature, and it still doesn't solve WebGL. |
| A game server on ECS Fargate or EC2 | Works, but needs TLS, a load balancer and scaling, and costs money while idle. Too much for a tap game. |
| AppSync Events (managed pub/sub over WebSockets) | A good fit too. We chose API Gateway because its route-per-Lambda model makes server-side scoring easier to read and test. Worth a look if the team prefers it. |
| Turn-based party over AppSync subscriptions in project A | The old fallback. It moves the game into Agneay's project and makes it turn-based. Keep it as plan C. |

## Plan of work for Prasanna

| When | Task | Done when |
| --- | --- | --- |
| Day 1 | Confirm the Region in AWS Settings and write it in the contracts. `cdk bootstrap` project C. | The Region is recorded and bootstrap succeeds |
| Days 2–3 | WebSocket API with `$connect` (authorizer), `$disconnect`, an echo route; party table | A test script connects with a token and gets an echo; a bad token is refused |
| Week 1 | Party API (`POST /party`, `GET /leaderboard`), resource policy for project A's role | Agneay's SigV4 call from project A returns an `endpoint` and tokens |
| Week 2 | `start`, `tap`, round timer, finalize, leaderboard; the Unity package with Chetan | Three browsers play a round together and the leaderboard shows it |
| Week 3 | Throttling, alarms, a 12-player load test, demo dry run | 12 simulated players finish a round with no errors |

## What each person needs to do

- **Prasanna:** review this design, record your Region, then build it in `party/`.
- **Chetan:** check the client notes above and pick the WebSocket package for WebGL.
- **Deeraj:** the reveal workflow reads `endpoint` instead of `ip` and `port` from `POST /party`.
- **Agneay:** after approval, swap `ip`/`port` for `endpoint` in the GraphQL schema and `openParty`.
