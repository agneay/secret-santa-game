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

enum GroupStatus { OPEN DRAWN REVEALED }

type Query {
  myGroups: [Group!]!
  myWishlist(groupId: ID!): Wishlist
  myAssignment(groupId: ID!): Assignment
  giftIdeas(groupId: ID!): [String!]!          # resolver calls the AI API (account D)
}

type Mutation {
  createGroup(name: String!, budget: Int!, currency: String!): Group!
  joinGroup(groupId: ID!): Group!
  setOffLimits(groupId: ID!, pairs: [PairInput!]!): Group!
  saveWishlist(groupId: ID!, items: [String!]!): Wishlist!
  runDraw(groupId: ID!): Group!                # organiser only
  dropOut(groupId: ID!): Group!
}

type Subscription {
  onGroupUpdated(groupId: ID!): Group @aws_subscribe(mutations: ["joinGroup", "runDraw", "dropOut", "setOffLimits"])
}

input PairInput { a: ID!, b: ID! }
```

Auth rules: a wishlist is readable only by its owner. An assignment is readable only by its
giver. `runDraw` is allowed only for the organiser.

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

The workflow stores each player's `playerSessionId` and passes it to that player through
AppSync, so the client can join the session.

## 3. AI API — owner: Deeraj · used by: `giftIdeas` resolver, reveal workflow

Lambda function URLs in account D, `AWS_IAM` auth.

```
POST /ideas
  request:  { "wishlist": ["books", "filter coffee"], "budget": 1000, "currency": "INR" }
  response: { "ideas": ["...", "...", "..."] }          # at most 5, each within budget

POST /voice
  request:  { "playerId": "u-1", "text": "Ho ho ho! You drew Prasanna!" }
  response: { "url": "https://...presigned-s3-url...", "expiresAt": "2026-12-24T20:00:00Z" }
```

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
