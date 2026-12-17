# Secret Santa: The Game

A Secret Santa gift exchange turned into a multiplayer Unity game, running on AWS.
Friends in different cities join a group, set a budget, share a private wishlist and
let the game draw who gives to whom. Nobody is matched with themselves or with a pair
the group has ruled out. On reveal night everyone joins a live party, unwraps their
assignment in a minigame and hears Santa announce who they drew.

> **Status:** planning. There is no code yet. This repo holds the plan, the architecture
> and the interfaces the team builds against.

![Architecture](docs/images/secret_santa_unity_game_aws.png)

## The hard parts

- **A valid draw with constraints.** No self-matches, no off-limits pairs, and a single
  gift chain wherever possible.
- **Late dropouts.** When someone leaves, re-link only the broken part of the chain. If that
  isn't allowed, make the smallest swap that works. Only the givers whose receiver changed are
  told, and nobody else's assignment is revealed.
- **Privacy.** You can read only your own wishlist and your own assignment. The full
  pairing table never reaches a player's device.

## Team

| Person | Owns | AWS account | Folder |
| --- | --- | --- | --- |
| Agneay B Nair | Core backend, integration lead | A (host) | [`backend/`](backend/) |
| Chetan Kumar G | Unity client and game delivery | B | [`unity/`](unity/) |
| Prasanna | Live reveal party (serverless WebSockets) | C | [`party/`](party/) |
| Deeraj | AI touches and reveal-night workflow | D | [`ai/`](ai/), plus `backend/reveal/` |

Each person has their own AWS account with $100 of free-tier credit. Credits can't be
moved between accounts, so the cost is spread out on purpose. See
[docs/aws-accounts-and-budget.md](docs/aws-accounts-and-budget.md).

## Repo layout

```
secret-santa-game/
├── backend/   AppSync API, Cognito, DynamoDB, draw and repair Lambdas, telemetry (account A)
│   └── reveal/  Reveal-night Step Functions workflow, schedules, SNS push (Deeraj, deployed to A)
├── unity/     Unity project: client, scenes, Addressables, WebGL build (Chetan)
├── party/     WebSocket party, Party API, leaderboard (account C)
├── ai/        Gift-ideas (Bedrock) and voice-line (Polly) APIs (account D)
└── docs/      Plan, architecture, contracts, budget, timeline, workflow
```

## Docs

| Doc | What's in it |
| --- | --- |
| [Architecture](docs/architecture.md) | Every AWS service, what it does and the numbered game flow |
| [Team and ownership](docs/team-and-ownership.md) | Who builds what, and what each person hands over |
| [Integration contracts](docs/integration-contracts.md) | GraphQL schema, Party API, AI API, event format, cross-account auth |
| [Party architecture](docs/party-architecture.md) | The reveal party on serverless WebSockets: design, protocol, security, cost |
| [AWS accounts and budget](docs/aws-accounts-and-budget.md) | How the four accounts fit together, cost estimates, guardrails |
| [Timeline](docs/timeline.md) | Phases, owners and gates |
| [Risks and fallbacks](docs/risks.md) | What could go wrong and the plan B for each |
| [Development workflow](docs/dev-workflow.md) | Branches, pull requests, sandboxes, secrets |
| [Per-person briefs and Claude prompts](docs/people/) | Each teammate's tasks by phase, plus prompts to paste into Claude |

## Ground rules

1. **Contracts first.** Nobody builds against another slice until its contract in
   `docs/integration-contracts.md` is frozen (end of day 2).
2. **Everything in code.** Any AWS resource comes from code in this repo, never from
   console clicks. That way any slice can be redeployed into another account.
3. **No secrets in Git.** No access keys, tokens or `.env` files, ever.
4. **Budget alarms on day 1.** Every account gets AWS Budgets alerts at $10, $25 and $50.
5. **Nothing runs while idle.** No game servers: the party uses serverless WebSockets
   ([design](docs/party-architecture.md)), so there's no fleet to remember to scale down.
