# party/ — live reveal party (account C)

**Owner:** Prasanna

The GameLift Realtime server script, the fleet configuration (scales to 0 when idle), the
`start-party` and `leaderboard` Lambdas behind IAM-auth function URLs, and the leaderboard table.

- Contract: [Party API](../docs/integration-contracts.md#2-party-api--owner-prasanna--used-by-reveal-workflow-unity)
- Cost rule: scale the fleet to 0, or delete it, after every test session
- Fallback: a turn-based party over AppSync subscriptions (see [risks](../docs/risks.md))

No code yet.
