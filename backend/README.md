# backend/ — core backend (account A)

**Owner:** Agneay B Nair · **Reveal workflow (`reveal/`):** Deeraj

Infrastructure as code for the host account: Cognito, the AppSync GraphQL API, DynamoDB tables,
the Draw and Dropout-repair Lambdas, the telemetry pipeline (Firehose → S3 → Athena) and CloudWatch alarms.

- Contract: [GraphQL schema](../docs/integration-contracts.md#1-graphql-schema--owner-agneay--used-by-chetan-deeraj)
- Calls: the Party API (account C) and the AI API (account D), signed with IAM
- Tooling: Amplify Gen 2 or CDK, to be decided on day 1 and recorded here

No code yet.
