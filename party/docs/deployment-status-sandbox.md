# Account C (Live Reveal Party): sandbox deployment status

Last verified: 2026-12-19, against `main` at `29a63cc`.

## Where it is deployed

| Item | Value |
| --- | --- |
| AWS account | `670163018229` (Account C) |
| Region | `ap-south-1` (Mumbai) |
| Stage | `sandbox` |
| Stacks | `SecretSanta-sandbox-Party-Data`, `SecretSanta-sandbox-Party-Realtime` (both `CREATE_COMPLETE`, created 2026-12-18) |
| Deploy identity | IAM user `secret-santa-deployer` (not root), CLI profile `secret-santa-deploy` |

## Endpoints for integration

These values come from the `SecretSanta-sandbox-Party-Realtime` stack outputs in CloudFormation:

| Output | Value |
| --- | --- |
| `CreatePartyUrl` | `https://afv43hsvmptog4yjjek6mmljwm0sxxbv.lambda-url.ap-south-1.on.aws/` |
| `LeaderboardUrl` | `https://5hh4e5ltpqckswqqs2xpicby640gjjmz.lambda-url.ap-south-1.on.aws/` |
| `WebSocketUrl` | `wss://qvo2v4zrjb.execute-api.ap-south-1.amazonaws.com/prod` |

Both Function URLs use `AWS_IAM` auth, so publishing the URLs does not grant anyone access. The request and response contract is in [`docs/party-checklist.md`](../../docs/party-checklist.md).

Read the outputs again at any time:

```powershell
aws cloudformation describe-stacks --stack-name SecretSanta-sandbox-Party-Realtime --region ap-south-1 --profile secret-santa-deploy --query "Stacks[0].Outputs"
```

## Account A callers (checked on the live Lambda resource policies)

| Function | Allowed principal | Actions |
| --- | --- | --- |
| CreateParty (`POST /party`) | `arn:aws:iam::965034585413:role/SecretSanta-sandbox-Reveal-RevealWorkerRole611048E7-YNT5F4Yem8x2` | `lambda:InvokeFunctionUrl` (condition: `FunctionUrlAuthType = AWS_IAM`), `lambda:InvokeFunction` |
| Leaderboard (`GET /leaderboard`) | `arn:aws:iam::965034585413:role/SecretSanta-sandbox-Api-LeaderboardFunctionServiceR-jVHAoJV4dFyK` | `lambda:InvokeFunctionUrl` (condition: `FunctionUrlAuthType = AWS_IAM`), `lambda:InvokeFunction` |

Each role is allowed on its own function only. Neither role has access to the other function.

## Verification performed

| Check | Result |
| --- | --- |
| `npm run build` | Passed |
| `npm test` | 85 of 85 tests passed (14 files) |
| IAM preflight (`npx tsx scripts/verify-iam-preflight.ts ...`) | `READ-ONLY PREFLIGHT PASSED` |
| `cdk synth --strict --all` with both caller role contexts | Passed; all 11 runtime roles have the `SecretSantaPartyRuntimeBoundary` permissions boundary |
| `cdk diff --all` against the live stacks | No differences in either stack, so no redeploy was needed |
| CDK bootstrap (`CDKToolkit`, version 34) | Execution policy is `SecretSantaPartyCfnExecPolicy` only, not AdministratorAccess |
| API Gateway CloudWatch role | Already set: `SecretSantaApiGatewayCloudWatchRole` |
| Unsigned request to each Function URL | `403` (IAM auth enforced) |
| WebSocket connection without a ticket | `401` (authorizer enforced) |

The full context used for synth, diff and deploy:

```powershell
npx cdk diff --all -c stage=sandbox -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary -c callerRoleArns=arn:aws:iam::965034585413:role/SecretSanta-sandbox-Reveal-RevealWorkerRole611048E7-YNT5F4Yem8x2 -c leaderboardCallerRoleArns=arn:aws:iam::965034585413:role/SecretSanta-sandbox-Api-LeaderboardFunctionServiceR-jVHAoJV4dFyK --profile secret-santa-deploy
```

## Not yet verified

- [x] **A successful signed call from Account A.** Agneay (Account A) confirmed on 2026-12-19 that signed calls from the Account A roles reach the Function URLs. This created 2 test parties, which still need cleaning up.
- [ ] **1-minute end-to-end reveal** from `docs/party-checklist.md`, with Chetan's game client connecting over `wss://`. This is being tested ahead of the rehearsal.
- **Deployer user hygiene.** MFA, access keys, group membership and the attachment state of the four customer managed policies were not inspected, because `secret-santa-deployer` cannot read IAM user details by design. A root or admin sign-in is needed to check them.
- **`SecretSantaPartyBootstrapOnce`.** The bootstrap is complete, so this temporary policy should be detached from `secret-santa-deployer` if it is still attached. This also needs a root or admin sign-in.
