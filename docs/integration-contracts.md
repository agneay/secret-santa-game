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

type Member { userId: ID!, displayName: String!, city: String, avatarKey: String }
type Pair   { a: ID!, b: ID! }

type Wishlist   { userId: ID!, groupId: ID!, items: [String!]!, updatedAt: AWSDateTime! }   # owner-only
type Assignment { groupId: ID!, giverId: ID!, receiverId: ID!, receiverName: String! }      # giver-only

# One per player, written by the reveal workflow when the party opens. Owner-only.
type PartyTicket {
  groupId: ID!
  userId: ID!
  gameSessionId: String!
  ip: String!
  port: Int!
  playerSessionId: String!
}

# A fresh presigned link to the player's own "You drew …" clip. Owner-only.
type VoiceLine { url: AWSURL!, expiresAt: AWSDateTime! }

enum GroupStatus { OPEN DRAWN REVEALED }

type Query {
  myGroups: [Group!]!
  myWishlist(groupId: ID!): Wishlist
  myAssignment(groupId: ID!): Assignment
  myPartyTicket(groupId: ID!): PartyTicket     # null until the party opens
  myVoiceLine(groupId: ID!): VoiceLine         # only when status is REVEALED; resolver calls POST /voice (account D)
  giftIdeas(groupId: ID!): [String!]!          # resolver calls the AI API (account D)
}

type Mutation {
  createGroup(name: String!, budget: Int!, currency: String!): Group!
  joinGroup(groupId: ID!): Group!
  setOffLimits(groupId: ID!, pairs: [PairInput!]!): Group!     # organiser only, status OPEN
  setRevealAt(groupId: ID!, revealAt: AWSDateTime!): Group!     # organiser only, before REVEALED
  saveWishlist(groupId: ID!, items: [String!]!): Wishlist!
  runDraw(groupId: ID!): Group!                                 # organiser only
  dropOut(groupId: ID!): Group!                                 # see "Dropping out" below

  # Called only by the reveal workflow (IAM auth). Stores one ticket per player
  # and sets the group's status to REVEALED.
  openParty(groupId: ID!, tickets: [PartyTicketInput!]!): Group! @aws_iam
}

type Subscription {
  onGroupUpdated(groupId: ID!): Group
    @aws_subscribe(mutations: ["joinGroup", "setOffLimits", "setRevealAt", "runDraw", "dropOut", "openParty"])
}

input PairInput { a: ID!, b: ID! }
input PartyTicketInput {
  userId: ID!
  gameSessionId: String!
  ip: String!
  port: Int!
  playerSessionId: String!
}
```

### Auth rules

- A wishlist is readable only by its owner.
- An assignment is readable only by its giver.
- A party ticket and a voice line are readable only by the player they belong to.
- `setOffLimits`, `setRevealAt` and `runDraw` are allowed only for the organiser.
- `openParty` accepts only IAM calls from the reveal workflow's role, never Cognito users.
- `onGroupUpdated` checks that the subscriber is a member of the group. Without that check, anyone
  who knows a group ID could watch it. `Group` never carries assignments, tickets or wishlists,
  so every member can safely receive every update.

### Reveal night, end to end

1. The workflow calls `POST /party` (Party API) and gets a `playerSessionId` for each player.
2. The workflow calls `openParty` with one ticket per player. The group becomes `REVEALED`.
3. `onGroupUpdated` tells every member's client that the status changed.
4. Each client calls `myPartyTicket` to join the GameLift session, and `myVoiceLine` to play its clip.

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

Lambda function URLs in account C, `AWS_IAM` auth.

```
POST /party
  request:  { "groupId": "g-123", "playerIds": ["u-1", "u-2", "u-3"] }
  response: { "gameSessionId": "...", "ip": "1.2.3.4", "port": 1935,
              "playerSessionIds": { "u-1": "psess-...", "u-2": "psess-..." } }

GET /leaderboard?groupId=g-123
  response: { "groupId": "g-123", "entries": [ { "userId": "u-1", "score": 120, "badges": ["fast-unwrapper"] } ] }
```

The workflow passes each player's `playerSessionId` to the `openParty` mutation. Each player
then reads only their own ticket with `myPartyTicket` (see "Reveal night, end to end" above).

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
- A resource-based policy on each function lets account A's workflow role and
  `giftIdeas` resolver role call `lambda:InvokeFunctionUrl`.
- Callers in account A sign their requests with SigV4.
- No API keys or shared secrets.

## Region

All four accounts use **one AWS Region**. Pick one where GameLift and the chosen Bedrock
model are both offered. Check in the console on day 1, then write the choice here:

- Region: `__________` (decided on ____)
