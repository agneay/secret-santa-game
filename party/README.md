# party/ — live reveal party (account C)

**Owner:** Prasanna

The reveal party runs on **serverless WebSockets**: an API Gateway WebSocket API with Lambda
route handlers, a Step Functions round timer, and DynamoDB for party state and the leaderboard.
The Party API (`POST /party`, `GET /leaderboard`) is a Lambda function URL with `AWS_IAM` auth.
No game servers: nothing runs, and nothing costs money, while nobody is playing.

- Design: [Party architecture](../docs/party-architecture.md) (why not GameLift, protocol, data model, security, cost)
- Contract: [Party API](../docs/integration-contracts.md#2-party-api--owner-prasanna--used-by-reveal-workflow-unity)
- Infrastructure: CDK in TypeScript, deployed to project C's selected Region, tagged
  `project=secret-santa` and `owner=prasanna`
- Fallback: a turn-based party over AppSync subscriptions in account A (see [risks](../docs/risks.md))

No code yet.
