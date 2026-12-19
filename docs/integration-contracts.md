# Integration contracts

These five interfaces are what lets four people build in parallel. Freeze them by the end
of day 2. After that, a change needs a pull request approved by everyone who uses that
contract. Every slice first builds against a mock of the others, then swaps in the real thing.

The shapes below are **drafts** for the team to agree on, not final code.

## 1. GraphQL schema — owner: Agneay · used by: Chetan, Deeraj

```graphql
type Group {
  id: ID!
  name: String!
  budget: Int!            # whole currency units, e.g. 1000
  currency: String!       # "INR"
  organiserId: ID!
  members: [Member!]!
  offLimits: [Pair!]!     # pairs who must not draw each other
  status: GroupStatus!    # OPEN | DRAWN | REVEALED
  revealAt: AWSDateTime
}

type Member { userId: ID!, displayName: String!, city: String, avatarKey: String }   # avatarKey: null until setAvatar; see "Avatars"
type Pair   { a: ID!, b: ID! }

type Wishlist   { userId: ID!, groupId: ID!, items: [String!]!, updatedAt: AWSDateTime! }   # owner-only
type Assignment { groupId: ID!, giverId: ID!, receiverId: ID!, receiverName: String! }      # giver-only

# One per player, written by the reveal workflow when the party opens. Owner-only.
type PartyTicket {
  groupId: ID!
  userId: ID!
  gameSessionId: String!   # the party ID
  endpoint: String!        # wss:// URL of the party's WebSocket API (project C)
  playerSessionId: String! # this player's join token
}

# A fresh presigned link to the player's own "You drew …" clip. Owner-only.
type VoiceLine { url: AWSURL!, expiresAt: AWSDateTime! }

# One player's running total across all of the group's party rounds. Members only.
type LeaderboardEntry {
  userId: ID!
  displayName: String!     # from the group's members
  score: Int!              # sum over every finished round
  badges: [String!]!       # union of badges earned in any round
}

enum GroupStatus { OPEN DRAWN REVEALED }

type Query {
  myGroups: [Group!]!
  myWishlist(groupId: ID!): Wishlist
  myAssignment(groupId: ID!): Assignment
  myGifteeWishlist(groupId: ID!): GifteeWishlist  # the person you're buying for: only when REVEALED, only the wishes you unlocked
  myPartyTicket(groupId: ID!): PartyTicket     # null until the party opens
  myVoiceLine(groupId: ID!): VoiceLine         # only when status is REVEALED; resolver calls POST /voice (account D)
  giftIdeas(groupId: ID!): [String!]!          # ideas for your giftee from your unlocked wishes, only when REVEALED; resolver calls the AI API (account D)
  leaderboard(groupId: ID!): [LeaderboardEntry!]!  # members only; resolver calls GET /leaderboard (account C)
}

type Mutation {
  createGroup(name: String!, budget: Int!, currency: String!): Group!
  joinGroup(groupId: ID!): Group!
  setOffLimits(groupId: ID!, pairs: [PairInput!]!): Group!     # organiser only, status OPEN
  setRevealAt(groupId: ID!, revealAt: AWSDateTime!): Group!     # organiser only, before REVEALED
  saveWishlist(groupId: ID!, items: [String!]!): Wishlist!   # 3 to 20 different wishes (WishlistTooShort below 3)
  runDraw(groupId: ID!): Group!                                 # organiser only
  dropOut(groupId: ID!): Group!                                 # see "Dropping out" below
  setAvatar(groupId: ID!, avatarKey: String!): Group!          # members only; preset keys, see "Avatars"

  # Called only by the reveal workflow (IAM auth). Stores one ticket per player
  # and sets the group's status to REVEALED.
  openParty(groupId: ID!, tickets: [PartyTicketInput!]!): Group! @aws_iam
}

type Subscription {
  onGroupUpdated(groupId: ID!): Group
    @aws_subscribe(mutations: ["joinGroup", "setOffLimits", "setRevealAt", "runDraw", "dropOut", "openParty", "setAvatar"])
}

input PairInput { a: ID!, b: ID! }
input PartyTicketInput {
  userId: ID!
  gameSessionId: String!
  endpoint: String!
  playerSessionId: String!
}
```

### Auth rules

- A wishlist is readable by its owner, and by the one player buying for them (their Santa) once
  the group is `REVEALED`, through `myGifteeWishlist`. Nobody else can read it, and the owner
  never learns who their Santa is. Wishlists can't be edited after the kickoff, so the Santa sees
  the final list.
- **Race for hints.** The Santa sees only the wishes they unlocked in the party, in the giftee's
  own order: `KICKOFF` the first wish (everyone, so nobody buys blind), `PLAYED` the first 2
  (played at least one round), `FASTEST` all of them (won a round: the `fast-unwrapper` badge).
  `GifteeWishlist` = `{ userId, groupId, items, lockedCount, unlockedBy, updatedAt }`. It is
  worked out from `GET /leaderboard` on every call, so it goes up as soon as a round's results
  are in; if account C can't be reached it falls back to `KICKOFF` rather than failing.
- A wishlist needs **at least 3 different wishes** (blank and repeated ones don't count), so every
  level unlocks something new. `saveWishlist` refuses fewer with a `WishlistTooShort` error.
- `giftIdeas` is for the caller's giftee: it sends the giftee's unlocked wishes and the group budget to
  `POST /ideas`, and only when the group is `REVEALED` (`NotRevealed` error before that,
  `NoAssignment` if the caller has nobody to buy for). The AI API sees the list, never names.
- An assignment is readable only by its giver.
- A party ticket and a voice line are readable only by the player they belong to.
- `setOffLimits`, `setRevealAt` and `runDraw` are allowed only for the organiser.
- `setAvatar` changes only the caller's own avatar, and only in a group they belong to.
- `openParty` accepts only IAM calls from the reveal workflow's role, never Cognito users.
- `onGroupUpdated` checks that the subscriber is a member of the group. Without that check, anyone
  who knows a group ID could watch it. `Group` never carries assignments, tickets or wishlists,
  so every member can safely receive every update.
- `leaderboard` is readable only by members of the group, checked by the resolver before it
  calls account C. Account C's `GET /leaderboard` can't check membership itself, which is why
  Unity reads it through AppSync and never calls account C directly.

### Avatars

Players pick one of a fixed set of avatars built into the game. There are no photo uploads.

- **Keys** (the resolver rejects anything else with `InvalidAvatar`): `avatar/elf`, `avatar/reindeer`,
  `avatar/snowman`, `avatar/santa`, `avatar/gingerbread`, `avatar/penguin`.
- **Per group:** `setAvatar` sets `Member.avatarKey` for the caller in that group, at any status, and
  fires `onGroupUpdated` so everyone sees it live. Joining the group again keeps the avatar.
- **Unity** ships the images in the build (`Resources/Avatars/`). When `avatarKey` is null or not a key
  it knows, it shows an initials badge instead, so a newer key never breaks an older build.
- Adding a key needs a change here first, then the backend, then the images.

### Leaderboard

Live round results reach players through the party WebSocket's `results` message. `leaderboard`
is for the running totals across every round the group has played, for the lobby and after the party.

- The resolver calls `GET /leaderboard?groupId=…` in account C (signed for `ap-south-1`), follows
  `nextToken` until it has every entry, and adds each player's `displayName` from the group's members.
  A player who is no longer a member shows their `userId` as the name.
- Entries are sorted by `score`, highest first, then by `userId`, the same order as the `results` message.
- Before the group's first finished round, the list is empty. Only players who finished at least
  one round appear; Unity shows other members with a score of 0 if it wants to.
- If account C can't be reached, `leaderboard` fails with a `LeaderboardUnavailable` error. It never
  returns made-up or partial scores.

### Reveal night, end to end

1. The workflow calls `POST /party` (Party API) and gets a `playerSessionId` for each player.
2. The workflow calls `openParty` with one ticket per player. The group becomes `REVEALED`.
3. `onGroupUpdated` tells every member's client that the status changed.
4. Each client calls `myPartyTicket` to join the party's WebSocket, and `myVoiceLine` to play its clip.

`myVoiceLine` asks the AI API for a new presigned link on every call, so a link never expires
before the player opens it. Polly runs only once per player because the clip is cached in S3.

### Dropping out

- **Before the draw** (`OPEN`): the member is removed from the group. Nothing else changes.
- **After the draw** (`DRAWN`): the leaver's giver is re-linked to the leaver's receiver. If that
  pair is off-limits, or would make someone their own giver, the repair makes the smallest swap
  that works. Only the givers whose receiver changed are told, and nobody else's assignment
  is shown or changed. If no valid repair exists, `dropOut` fails with an error that names the
  blocking rule, and the organiser decides what to relax.
- **After reveal** (`REVEALED`): `dropOut` is rejected.

## 2. Party API — owner: Prasanna · used by: reveal workflow, Unity

Account C owns the **Live Reveal Party** (`party/`) in AWS Region **`ap-south-1` (Asia Pacific – Mumbai)**. The party runs on Amazon API Gateway WebSocket API + AWS Lambda + DynamoDB + Step Functions Standard (not GameLift); see [Party architecture](party-architecture.md) and [Unity integration contract](../party/docs/unity-integration.md).

**Deployed Endpoint Contracts *(actual URLs supplied post-deployment from stack outputs — do not invent URLs)*:**
- **WebSocket Endpoint (`WebSocketUrl`):** `wss://<api-id>.execute-api.ap-south-1.amazonaws.com/prod`. This **bare** URL (with no query string) is also the ticket `endpoint` returned by `POST /party` and written to `PartyTicket` by `openParty`. Clients connect to `<endpoint>?party=<gameSessionId>&token=<playerSessionId>` (validated on `$connect` via Lambda `REQUEST` authorizer with SHA-256 constant-time token comparison), then send `{"action":"sync"}` on open.
- **Party Creation Endpoint (`CreatePartyUrl`):** `AWS_IAM`-authenticated Lambda Function URL (`POST /party`), invoked cross-account by Account A's reveal workflow role (`us-east-1` -> `ap-south-1`, SigV4 service `lambda`, region `ap-south-1`).
- **Leaderboard Endpoint (`LeaderboardUrl`):** `AWS_IAM`-authenticated Lambda Function URL (`GET /leaderboard?groupId=<groupId>[&limit=50&nextToken=<cursor>]`), signed SigV4 for region `ap-south-1` / service `lambda` by Account A's `leaderboard` resolver role only (passed as `-c leaderboardCallerRoleArns=...`). Unity never calls it directly; it reads the `leaderboard` query (see "Leaderboard" in section 1).
- **Cross-Account Auth Requirements:** Both Function URLs require `AuthType: AWS_IAM` with resource policies granting `lambda:InvokeFunctionUrl` (`lambda:FunctionUrlAuthType = AWS_IAM`) and `lambda:InvokeFunction` exclusively to explicit `ArnPrincipal` caller role ARNs (`-c callerRoleArns=...`, optional `-c leaderboardCallerRoleArns=...`). No API keys, no wildcard `*` principals, and no account-wide `AccountPrincipal` fallback.

```
POST /party
  request:  { "groupId": "g-123", "playerIds": ["u-1", "u-2", "u-3"] }
  response: { "gameSessionId": "pty-...",
              "endpoint": "wss://<api-id>.execute-api.ap-south-1.amazonaws.com/prod",
              "expiresAt": "2026-12-24T22:00:00Z",
              "playerSessionIds": { "u-1": "<join token>", "u-2": "<join token>" } }

GET /leaderboard?groupId=g-123
  response: { "groupId": "g-123", "entries": [ { "userId": "u-1", "score": 120, "badges": ["fast-unwrapper"] } ] }
```

Calling `POST /party` again for the same `groupId` before anyone connects returns the same
party with **new** tokens; the caller must use the tokens from the latest response. Each ticket's
`endpoint` is always the bare `wss://...` URL without query parameters (`openParty` rejects query
strings on `PartyTicket.endpoint`). The workflow passes each player's `gameSessionId`, bare
`endpoint`, and `playerSessionId` to the `openParty` mutation. Each player then reads only their own
ticket with `myPartyTicket` (see "Reveal night, end to end" above), appends `?party=<gameSessionId>&token=<playerSessionId>`
when connecting, and sends `{"action":"sync"}` after opening. The WebSocket messages are defined
in [Party architecture](party-architecture.md#the-websocket-protocol).

## 3. AI API — owner: Deeraj · used by: `giftIdeas` and `myVoiceLine` resolvers

Lambda function URLs in account D, `AWS_IAM` auth.

```
POST /ideas
  request:  { "wishlist": ["books", "filter coffee"], "budget": 1000, "currency": "INR" }
  response: { "ideas": ["...", "...", "..."] }          # at most 5, each within budget

POST /voice
  request:  { "groupId": "g-123", "playerId": "u-1", "text": "Ho ho ho! You drew Prasanna!" }
  response: { "url": "https://...presigned-s3-url...", "expiresAt": "2026-12-24T20:00:00Z" }
```

`/voice` caches each clip in S3 under the group, the player and a hash of the text. A repeat
call returns a fresh presigned link to the cached clip without running Polly again. If a dropout
repair changes someone's receiver, the new text gets a new clip. Links should last about an hour.
The `myVoiceLine` resolver asks for a new one whenever a player opens the reveal.

## 4. Game event — owner: Agneay · used by: Chetan

One JSON object per event, sent to Firehose:

```json
{ "eventType": "wishlist_saved", "playerId": "u-1", "groupId": "g-123",
  "ts": "2026-12-20T18:04:11Z", "props": { "items": 4 } }
```

Agreed `eventType` values (add more by pull request): `app_open`, `sign_in`, `group_joined`,
`wishlist_saved`, `draw_run`, `reveal_opened`, `party_joined`, `minigame_finished`.

## 5. Cross-account auth — owners: Prasanna, Deeraj · used by: Agneay

- Each function URL in accounts C and D uses `AuthType: AWS_IAM`.
- A resource-based policy on each function lets the account A roles that call it
  (the reveal workflow role, the `giftIdeas` and `myVoiceLine` resolver roles for account D, and the
  `leaderboard` resolver role for account C's `GET /leaderboard`) call `lambda:InvokeFunctionUrl` (with
  `lambda:FunctionUrlAuthType = AWS_IAM`) and `lambda:InvokeFunction`. Newer function URLs
  check both.
- Callers in account A sign their requests with SigV4, for the callee's Region (see "Regions").
- No API keys or shared secrets.

## Regions

We can't share one Region. Each of our projects in the new AWS experience is fixed to the
Region of its owner's contact address, and resources can't be created anywhere else. Each
owner checks theirs in AWS Settings > View all projects > Overview > Additional info > Region
and writes it here:

| Project | Owner | Region | Confirmed |
| --- | --- | --- | --- |
| A (backend) | Agneay | `us-east-1` | 2026-12-17 |
| B (Unity client and hosting) | Chetan | `us-east-1` | 2026-12-18 |
| C (party) | Prasanna | `ap-south-1` — Asia Pacific (Mumbai) | 2026-12-18 (confirmed for Account C) |
| D (AI and reveal) | Deeraj | `ap-southeast-2` | 2026-12-17 |

What this means for the contracts:

- **Calls between projects are HTTPS, so they work across Regions.** Clients and resolvers
  call the URLs in sections 2 and 3 wherever they run. Nothing is replicated across Regions.
- **Sign for the callee's Region.** A SigV4 request to a function URL must be signed for the
  Region in its hostname (`<id>.lambda-url.<region>.on.aws`), not the caller's Region.
- **Each service lives in its owner's Region.** Check that a service and model you need are
  offered in your Region on day 1 (API Gateway WebSockets for C, the Bedrock model for D). If one isn't,
  raise it in the team chat; don't create anything in another Region.
- **Latency:** A (us-east-1) to D (ap-southeast-2) adds roughly 200 ms per call. That's fine
  for gift ideas and voice lines. Keep chatty, real-time traffic inside one project.
