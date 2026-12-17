# Team and ownership

Each person owns one slice end to end, plus the AWS account it runs in. While building,
everyone deploys a personal sandbox copy into their own account. The final demo stack is
deployed from `main`.

| Person | Account | Builds | AWS services | Hands over |
| --- | --- | --- | --- | --- |
| Agneay B Nair | A — host (core backend, integration lead) | Backend infrastructure as code (Amplify Gen 2 or CDK), GraphQL schema and auth rules, Draw and Dropout-repair Lambdas, telemetry pipeline, final deploy | Cognito, AppSync, Lambda, DynamoDB, Firehose, S3, Athena, CloudWatch | `schema.graphql` and test users by day 2; a sandbox endpoint for the others |
| Chetan Kumar G | B — game client and delivery | Unity game: sign-in, lobby, wishlist, draw and reveal screens, GraphQL client with subscriptions, Addressables, WebGL build and hosting | S3, CloudFront, WAF (demo week only), Cognito through the SDK | WebGL URL, Addressables catalog URL, a playable build every week |
| Prasanna | C — live reveal party | The party's WebSocket API and game Lambdas, the round timer, the Party API (`POST /party`, `GET /leaderboard`) behind function URLs, the Unity realtime module (paired with Chetan) | API Gateway (WebSocket), Lambda, Step Functions, DynamoDB | Party API plus a Unity package for joining a party |
| Deeraj | D — AI touches and reveal night | Gift-ideas API (Bedrock), voice-line API (Polly → S3), the reveal-night Step Functions workflow, EventBridge schedules and SNS push (code in `backend/reveal/`, deployed to A) | Bedrock, Polly, S3 in D; Step Functions, EventBridge Scheduler, SNS in A | AI API; the reveal workflow merged into `backend/` |

## Pairings

- **Chetan and Prasanna** pair on the Unity realtime client: joining a session and syncing the minigame.
- **Agneay and Deeraj** pair on the reveal workflow, which runs in account A and calls accounts C and D.
- **Chetan and Agneay** pair on the GraphQL client and the subscription that drives the lobby.

## Access

- Agneay creates IAM roles in account A for the other three so they can deploy and debug there.
- Nobody shares root logins or long-lived access keys.
- Nobody joins an AWS Organization: on a free-plan account that ends the free-tier credits immediately.
