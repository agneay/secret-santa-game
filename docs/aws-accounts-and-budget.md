# AWS accounts and budget

Four accounts with $100 of free-tier credit each is enough. The serverless core should cost
a few dollars over a hackathon. The one service that can burn real credit is GameLift,
if an instance is left running.

## Rules that shape the plan

- **Credits stay in the account that earned them.** They can't be transferred to another
  AWS account.
- **Don't join an AWS Organization.** When a free-plan account joins one, it's upgraded
  to a paid plan and its free-tier credits expire immediately.
- **Free-plan accounts can't use some services.** If GameLift (or anything else) is blocked,
  upgrading that account to a paid plan within the first 6 months keeps its credits.
- **Credits expire 6 months after sign-up.** Note each account's expiry date below.

Source: [AWS Free Tier FAQs](https://aws.amazon.com/free/faqs/).

## Accounts

| Account | Owner | Runs | Credit expiry |
| --- | --- | --- | --- |
| A — host | Agneay | Core backend, reveal workflow, telemetry | |
| B — client | Chetan | WebGL build and asset hosting | |
| C — party | Prasanna | GameLift Realtime, Party API, leaderboard | |
| D — AI | Deeraj | Bedrock, Polly, AI API | |

## Cost estimates

These are rough estimates for hackathon-scale use (a few testers, a few weeks), not quotes.

| Account | Main costs | Estimate |
| --- | --- | --- |
| A — host | AppSync, Lambda, DynamoDB, Step Functions, Scheduler, SNS, Firehose, Athena, CloudWatch | under $5 (mostly inside always-free limits) |
| B — client | S3 storage, CloudFront transfer | under $3; WAF adds a few dollars a month, so switch it on only for the demo |
| C — party | GameLift instance hours (Linux c6g.large about $0.088/h, c5a.large about $0.099/h) | about $4 for 40 test hours; about $65 if left on for a month |
| D — AI | Bedrock calls (use a small model), Polly characters, S3 | under $5 |

GameLift prices are from [Amazon GameLift Servers pricing](https://aws.amazon.com/gamelift/servers/pricing/)
(US East, Ohio, on-demand Linux). Check the price for the Region you pick.

## Guardrails (everyone, day 1)

- [ ] Turn on MFA for the root user, then work from an IAM user or role.
- [ ] Set AWS Budgets alerts at $10, $25 and $50.
- [ ] Tag every resource with `project=secret-santa` and `owner=<your name>`.
- [ ] Prasanna: scale the GameLift fleet to 0, or delete it, after every test session.
- [ ] Turn on Cost Explorer so the team can review spending in the weekly sync.
