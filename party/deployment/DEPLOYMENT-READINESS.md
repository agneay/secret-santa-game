# Account C — Deployment Readiness Runbook

**Component:** `party/` (Live Reveal Party) | **AWS Account:** `670163018229` | **Region:** `ap-south-1`  
**Important:** This repository contains **zero deployed AWS resources** today. Every resource-changing command below requires Prasannaa's explicit approval and **must** use short-lived `aws login` credentials (zero IAM users or static access keys).

---

## 1. Pre-Deployment Gates (Human Action Required Before Deploying)

1. **Merge Prerequisite PRs:**
   - ~~Merge PR #15 (`fix/party-finalization-reliability`)~~ — **MERGED** (`5c900b4`). H-1/M-1/M-2 finalization reliability fixes and 70 unit/mocked-integration tests are on `origin/main`.
   - Push and merge the separate Account C region PR (`chore/account-c-region-ap-south-1`) so `party/cdk.json` defaults `region` to `ap-south-1` and `docs/integration-contracts.md` records `ap-south-1` *(currently preserved locally in `stash@{0}`, not yet pushed/merged)*.
   - Merge PR #17 (`chore/party-deployment-readiness`) after teammate review.
2. **Short-Lived `aws login` CLI Identity (No IAM Users / No Access Keys):** Authenticate via `aws login --profile <AWS_LOGIN_PROFILE>` per [security/deployment-permissions-design.md](security/deployment-permissions-design.md). Never create IAM users or static access keys.
3. **Choose Bootstrap Model (Option A vs. Option B):** Either create `SecretSantaPartyRuntimeBoundary` + `SecretSantaPartyCfnExecPolicy` and apply `PermissionsBoundary.of(app).apply(...)` in `party/bin/app.ts` (**Option A**, least-privilege), or explicitly approve default CDK bootstrap for the short-lived sandbox (**Option B**) per Section 5 of [security/deployment-permissions-design.md](security/deployment-permissions-design.md).
4. **AWS Spend Limit & Budgets:** Set the project **Spend Limit** in **AWS Settings -> Billing** and create the `$10.00/mo` budget (`50%`/`80%`/`100%` actual + `100%` forecast alerts) per [security/aws-budget-and-cost-plan.md](security/aws-budget-and-cost-plan.md).
5. **Teammate Inputs:** Obtain `<ACCOUNT_A_REVEAL_ROLE_ARN>` (and Unity `GET /leaderboard` auth decision) per [security/cross-account-access.md](security/cross-account-access.md).

---

## 1.1 Synthesized Resource Inventory (`stage=sandbox` / `stage=demo`, `ap-south-1`)

Verified directly from `party/cdk.out/SecretSanta-sandbox-Party-{Data,Realtime}.template.json` via `npx cdk synth --strict -c region=ap-south-1`:

| Logical Name / Group | AWS Resource Type | Region | Purpose | Estimated Cost Driver | Deletion / Retention (`sandbox` vs `demo`) |
| --- | --- | --- | --- | --- | --- |
| `PartyStateTable6DBE4BCD` | `AWS::DynamoDB::Table` | `ap-south-1` | Party META, player scores/hashes, `CONN#`, `GROUP#` lookup (`PAY_PER_REQUEST`, TTL `expiresAt`) | Read/Write Request Units (`$0` idle; low KB writes per tap/sync) | `sandbox`: `DESTROY` (`Del=Delete`); `demo`: `RETAIN`, `DeletionProtection=true`, PITR |
| `LeaderboardTableEE164F4B` | `AWS::DynamoDB::Table` | `ap-south-1` | Finalized party results & badges per `groupId` / `userId` (`PAY_PER_REQUEST`) | Write Units on finalization; Read Units on `GET /leaderboard` | `sandbox`: `DESTROY` (`Del=Delete`); `demo`: `RETAIN`, `DeletionProtection=true`, PITR |
| `PartyWebSocketApiA3347A41` | `AWS::ApiGatewayV2::Api` | `ap-south-1` | WebSocket API routing on `$request.body.action` | Connection minutes + WebSocket messages (32 KB increments) | Destroyed with stack |
| `PartyWebSocketApiConnectAuthorizerC78C871F` | `AWS::ApiGatewayV2::Authorizer` | `ap-south-1` | `REQUEST` authorizer validating `party` + `token` on `$connect` | Authorizer Lambda invocations (once per socket connect) | Destroyed with stack |
| `PartyWebSocketApi{connect,disconnect,echo,sync,start,tap}Route*` + `*Integration*` (6 + 6) | `AWS::ApiGatewayV2::Route` / `Integration` | `ap-south-1` | Wire `$connect`, `$disconnect`, `echo`, `sync`, `start`, `tap` to Lambdas | Included in WebSocket message pricing | Destroyed with stack |
| `PartyWebSocketProdStage88702E0D` | `AWS::ApiGatewayV2::Stage` | `ap-south-1` | `prod` stage (`rateLimit: 100`, `burstLimit: 200`, safe access logs without `$context.queryString`) | Access log ingestion (`<= 50 KB` free/low per session) | Destroyed with stack |
| `PartyWebSocket{Authorizer,Connect,Disconnect,Echo,Sync,Start,Tap}Fn` (7) | `AWS::Lambda::Function` | `ap-south-1` | Node.js 22 ARM64 WebSocket handlers (`256 MB`) | Requests + GB-seconds (`1M` reqs / `400k` GB-s Free Tier) | Destroyed with stack |
| `RoundTimerFinalizeFn5BB569B2` | `AWS::Lambda::Function` | `ap-south-1` | Step Functions finalizer + `record_failure` Catch handler (`256 MB`, `nodejs22.x`, `arm64`) | Invoked once at round end (+ retries on failure) | Destroyed with stack |
| `PartyHttpApi{CreateParty,Leaderboard}Fn` (2) | `AWS::Lambda::Function` | `ap-south-1` | HTTP `POST /party` & `GET /leaderboard` (`256 MB`, `nodejs22.x`, `arm64`) | Minimal (once per group party creation + leaderboard views) | Destroyed with stack |
| `PartyHttpApi{CreateParty,Leaderboard}FnFunctionUrl*` (2) | `AWS::Lambda::Url` | `ap-south-1` | HTTPS Function URLs (`AuthType: AWS_IAM`) | No separate URL surcharge beyond Lambda invocation | Destroyed with stack |
| `RoundTimerStateMachineF63BB3B8` | `AWS::StepFunctions::StateMachine` | `ap-south-1` | `STANDARD` 60 s round timer + retries + `RecordFinalizeFailure` Catch | State transitions (~6 per round; `4,000`/mo always-free) | `sandbox`: `DESTROY`; `demo`: `DESTROY` (`RemovalPolicy.DESTROY` on machine, logs retained) |
| `Party*FnServiceRole*` + `RoundTimerStateMachineRole` (11 + 11) | `AWS::IAM::Role` / `AWS::IAM::Policy` | Global (`670163018229`) | Least-privilege per-Lambda runtime roles & Step Functions role | `$0` (IAM has no charge) | Destroyed with stack |
| `Party*FnLogs*`, `PartyWebSocketAccessLogs*`, `RoundTimerTimerLogs*` (12) | `AWS::Logs::LogGroup` | `ap-south-1` | Lambda JSON logs, WS stage access logs, SFN execution logs | Ingestion + storage (`5 GB` always-free ingestion) | `sandbox`: `7d` + `DESTROY`; `demo`: `30d` + `RETAIN` |
| `*IntegrationPermission*`, Authorizer Permission, optional URL Permissions (7+) | `AWS::Lambda::Permission` | `ap-south-1` | Principal-scoped invoke grants (no `*` wildcard public invoke) | `$0` | Destroyed with stack |

---

## 2. Phase A — READ-ONLY Pre-Flight Commands

Safe to run at any time; modifies **zero** AWS resources:

```powershell
# 1. Verify active `aws login` temporary session (expected account: 670163018229; zero IAM user keys)
aws sts get-caller-identity --profile <AWS_LOGIN_PROFILE>

# 2. Verify CLI target region configuration (expected: ap-south-1)
aws configure get region --profile <AWS_LOGIN_PROFILE>

# 3. Local build, unit/mocked-integration tests, and strict CDK CloudFormation synthesis
cd party
npm run build
npm test
npx cdk synth --strict -c region=ap-south-1

# 4. Compare local templates against live AWS stacks (only after initial deploy exists)
npx cdk diff --all -c stage=sandbox -c region=ap-south-1 --profile <AWS_LOGIN_PROFILE>
```

---

## 3. Phase B — RESOURCE-CHANGING Deployment Commands *(Require Explicit Approval)*

### Step B1: One-Time CDK Bootstrap (`ap-south-1`)
- **What it does:** Creates `CDKToolkit` CloudFormation stack, encrypted S3 assets bucket (`cdk-*-assets-670163018229-ap-south-1`), SSM version param, and CDK bootstrap IAM roles.
- **Potential cost:** Typically `< $0.05/mo` S3 asset storage unless KMS/ECR images are added (this project uploads small Lambda zips only, no Docker images).
- **Requires:** Explicit approval. For Option A (least privilege), create `SecretSantaPartyRuntimeBoundary` + `SecretSantaPartyCfnExecPolicy` first and ensure `PermissionsBoundary.of(app).apply(...)` is added to `party/bin/app.ts`; for Option B (short-lived sandbox), pass default bootstrap flags.

```powershell
cd party
# Option A (least privilege — requires PermissionsBoundary.of(app).apply(...) in CDK first):
npx cdk bootstrap aws://670163018229/ap-south-1 --cloudformation-execution-policies arn:aws:iam::670163018229:policy/SecretSantaPartyCfnExecPolicy --profile <AWS_LOGIN_PROFILE>
```

### Step B2: Deploy Sandbox Stacks (`stage=sandbox`)
- **What it does:** Creates/updates `SecretSanta-sandbox-Party-Data` (2 on-demand DynamoDB tables with `DESTROY` policy) and `SecretSanta-sandbox-Party-Realtime` (10 Lambdas, WebSocket API `prod` stage, Step Functions Standard timer, 2 `AWS_IAM` Function URLs, 12 `7d` CloudWatch LogGroups).
- **Potential cost:** Usage-based pay-per-request (near `$0` while idle; monitor via Spend Limit + `$10` AWS Budget).
- **Requires:** Explicit approval. Omit `-c callerRoleArns=` only for isolated sandbox smoke tests; pass `-c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN>` once provided by Deeraj/Agneay.

```powershell
cd party
npx cdk deploy --all -c stage=sandbox -c region=ap-south-1 -c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN> --profile <AWS_LOGIN_PROFILE>
```

*(Deploy `stage=demo` ONLY after all live sandbox tests in [testing/live-aws-validation-plan.md](testing/live-aws-validation-plan.md) pass and cross-account roles are verified. Remember `stage=demo` enables `DeletionProtectionEnabled: true` & `RemovalPolicy.RETAIN` on DynamoDB tables and `30d` retained logs.)*

---

## 4. Phase C — Post-Deployment Read-Only & Safe Smoke Verification

```powershell
# [READ-ONLY] Inspect CloudFormation stack outputs (WebSocketUrl, CreatePartyUrl, LeaderboardUrl, AllowedPartyCallers)
aws cloudformation describe-stacks --stack-name SecretSanta-sandbox-Party-Realtime --region ap-south-1 --profile <AWS_LOGIN_PROFILE> --query "Stacks[0].Outputs"

# [READ-ONLY] Inspect Table TTL & BillingMode
aws dynamodb describe-time-to-live --table-name SecretSanta-sandbox-Party-State --region ap-south-1 --profile <AWS_LOGIN_PROFILE>

# [RESOURCE-CHANGING IN SANDBOX] Synthetic SigV4 & WebSocket smoke checks (small usage cost)
cd party
npx tsx scripts/sigv4-test.ts <CreatePartyUrl> <LeaderboardUrl>
npx tsx scripts/seed-party.ts --group g-smoke-1 --users "u-smoke-1,u-smoke-2" --write-aws --table SecretSanta-sandbox-Party-State --region ap-south-1 --profile <AWS_LOGIN_PROFILE>
```

---

## 5. Rollback & Cleanup Considerations

- **Sandbox Code Rollback:** Revert the commit in Git -> re-run `npm test` -> `npx cdk deploy --all -c stage=sandbox -c region=ap-south-1`.
- **Sandbox Teardown (`RESOURCE-CHANGING`):** `npx cdk destroy SecretSanta-sandbox-Party-Realtime SecretSanta-sandbox-Party-Data -c stage=sandbox -c region=ap-south-1 --profile <AWS_LOGIN_PROFILE>` cleanly deletes all sandbox resources (`RemovalPolicy.DESTROY`).
- **Demo Protection Note:** `SecretSanta-demo-Party-Data` cannot be deleted by `cdk destroy` while `DeletionProtectionEnabled: true` is active and retains its DynamoDB tables and logs intentionally to safeguard live event scores.
