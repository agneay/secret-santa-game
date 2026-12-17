# Architecture

The Unity game talks to AWS for everything: downloading the game, signing in, game
state, the draw, the live reveal party, AI touches and telemetry.

![Architecture](images/secret_santa_unity_game_aws.png)

An [SVG version](images/secret_santa_unity_game_aws.svg) of the diagram stays sharp in slides.

## Services by area

| Area | Service | Role | Account | Owner |
| --- | --- | --- | --- | --- |
| Delivery | AWS WAF | Protects the CDN; switched on for demo week only | B | Chetan |
| Delivery | CloudFront | Serves the WebGL build and asset bundles | B | Chetan |
| Delivery | S3 | Stores the WebGL build and Addressables (avatars, ornaments, music) | B | Chetan |
| Identity | Cognito | User pool for accounts; identity pool for short-lived AWS credentials in Unity | A | Agneay |
| Game API | AppSync (GraphQL) | Lobby, groups, wishlists, draw, live subscriptions | A | Agneay |
| Game logic | Lambda: Draw | Finds a valid pairing: no self-matches, no off-limits pairs | A | Agneay |
| Game logic | Lambda: Dropout repair | Re-links only the broken part of the gift chain | A | Agneay |
| Game logic | Lambda: Gift ideas | Reads a wishlist and asks Bedrock for ideas within budget | D | Deeraj |
| Data | DynamoDB | Groups and wishlists (owner-only), assignments (giver-only) | A | Agneay |
| Data | DynamoDB | Progress, badges, leaderboard | C | Prasanna |
| Reveal night | EventBridge Scheduler | Wishlist-deadline nudges, reveal-day trigger | A | Deeraj |
| Reveal night | Step Functions | Reveal-night workflow: voice lines, party, push | A | Deeraj |
| Reveal night | SNS | Mobile push (Android through Firebase) | A | Deeraj |
| Reveal night | API Gateway WebSocket + Lambda + Step Functions | Live party with the unwrap minigame ([design](party-architecture.md)) | C | Prasanna |
| AI | Bedrock | Gift ideas within budget | D | Deeraj |
| AI | Polly + S3 | Santa's "You drew …" voice line, cached in S3 | D | Deeraj |
| Telemetry | Firehose → S3 → Athena | Game events into a data lake you can query | A | Agneay |
| Ops | CloudWatch | Logs and alarms for Lambda, AppSync and API Gateway | all | each owner |

Unity has no official AWS icon, so the diagram draws it as a generic client.

## Game flow

1. **Download.** The player gets the WebGL build and asset bundles from CloudFront (with WAF in front), served from S3.
2. **Sign in.** Cognito returns tokens. The identity pool gives the client short-lived AWS credentials.
3. **Play.** Unity sends GraphQL queries and mutations to AppSync and subscribes to live group updates over WebSockets.
4. **Wishlist and budget.** These are saved to DynamoDB, and only the owner can read them.
5. **Draw.** The organiser starts the draw. The Draw Lambda writes assignments that only each giver can read.
   If someone drops out, the Dropout-repair Lambda re-links the chain.
6. **Reveal day.** EventBridge Scheduler starts the reveal-night Step Functions workflow.
7. **Open the party.** The workflow calls the Party API (account C), which creates the party and a join token per player.
8. **Push.** The workflow sends an SNS push notification inviting everyone.
9. **Open the game.** Players open the game from the notification. Each one fetches their private
   voice line (`myVoiceLine`) and party ticket (`myPartyTicket`) through AppSync. Polly generated
   the clip and cached it in S3 in account D.
10. **Join the party.** Players connect to the party's WebSocket API and play the unwrap minigame.
11. **Results.** When the round timer fires, the party saves badges and scores to the leaderboard.

Extras: the Gift-ideas API (Bedrock) can be called any time from the wishlist screen.
Game events stream to Firehose for analysis in Athena.

## How the four accounts connect

```
                 Unity game (players' phones and browsers)
                 │ download            │ sign in, GraphQL          │ join party
                 ▼                     ▼                           ▼
        ┌──────────────┐     ┌─────────────────────┐  IAM  ┌──────────────────┐
        │ Account B    │     │ Account A (host)    │──────▶│ Account C        │
        │ S3+CloudFront│     │ Cognito, AppSync,   │       │ WebSocket party, │
        │ WebGL build  │     │ Lambda, DynamoDB,   │       │ API, leaderboard │
        └──────────────┘     │ Step Functions, SNS,│  IAM  ├──────────────────┤
                             │ Firehose, Athena    │──────▶│ Account D        │
                             └─────────────────────┘       │ AI API, Bedrock, │
                                                           │ Polly, S3        │
                                                           └──────────────────┘
```

Account A calls C and D through Lambda function URLs signed with IAM (`AWS_IAM` auth).
Credits never move between accounts; only signed API calls cross the boundaries.
