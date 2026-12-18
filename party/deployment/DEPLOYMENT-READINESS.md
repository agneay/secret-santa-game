# Account C — Deployment Readiness Runbook

**Component:** `party/` (Live Reveal Party) | **AWS Account:** `670163018229` | **Region:** `ap-south-1`  
**Important:** This repository contains **zero deployed AWS resources** today. Every resource-changing command below requires Prasannaa's explicit approval and **must** use short-lived `aws login` credentials (zero IAM users or static access keys).

---

## 1. Pre-Deployment Gates (Human Action Required Before Deploying)

1. **Merge Prerequisite PRs:**
   - ~~PR #15 (`fix/party-finalization-reliability`)~~ — **MERGED** (`5c900b4`).
   - ~~PR #17 (`chore/party-deployment-readiness`)~~ — **MERGED**.
   - ~~PR #19 (`fix/party-cdk-permissions-boundary`)~~ — **MERGED** (`89e8570`).
   - Push and merge the separate Account C region PR (`chore/account-c-region-ap-south-1`) so `party/cdk.json` defaults `region` to `ap-south-1` and `docs/integration-contracts.md` records `ap-south-1` *(currently preserved locally in `stash@{0}`, not yet pushed/merged)*.
   - Merge this security-remediation PR (`fix/account-c-deployment-fail-closed`).
2. **Short-Lived `aws login` CLI Identity (No IAM Users / No Access Keys):** Authenticate via `aws login --profile <AWS_LOGIN_PROFILE>` per [security/deployment-permissions-design.md](security/deployment-permissions-design.md). Never create IAM users or static access keys.
3. **Pre-Create Hardened Option A Policies (Mandatory Before Hardened Bootstrap & Deploy):**
   - Because `SecretSantaPartyCfnExecPolicy` denies `iam:CreatePolicy` and CDK references an external policy ARN (`ManagedPolicy.fromManagedPolicyArn`), the account owner **must first create** both customer-managed policies in Account `670163018229`:
     1. `SecretSantaPartyRuntimeBoundary` (from [security/runtime-permissions-boundary.json](security/runtime-permissions-boundary.json))
     2. `SecretSantaPartyCfnExecPolicy` (from [security/deployment-policy-draft.json](security/deployment-policy-draft.json), replacing `<RUNTIME_PERMISSIONS_BOUNDARY_NAME>` with `SecretSantaPartyRuntimeBoundary`).
   - Account C synthesizes **fail-closed** (`readStageConfig` rejects missing `-c permissionsBoundaryArn=...` in both `sandbox` and `demo`; `demo` also prohibits `-c allowUnboundedSandbox=true`).
4. **AWS Spend Limit & Budgets:** Set the project **Spend Limit** in **AWS Settings -> Billing** and create the `$10.00/mo` budget (`50%`/`80%`/`100%` actual + `100%` forecast alerts) per [security/aws-budget-and-cost-plan.md](security/aws-budget-and-cost-plan.md).
5. **Teammate Inputs:** Obtain `<ACCOUNT_A_REVEAL_ROLE_ARN>` (and Unity `GET /leaderboard` auth decision) per [security/cross-account-access.md](security/cross-account-access.md).

---

## 1.1 Synthesized Resource Inventory (`stage=sandbox` / `stage=demo`, `ap-south-1`)

Verified directly from `party/cdk.out/SecretSanta-sandbox-Party-{Data,Realtime}.template.json` via strict bounded `cdk synth`:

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
| `Party*FnServiceRole*` + `RoundTimerStateMachineRole` (11 + 11) | `AWS::IAM::Role` / `AWS::IAM::Policy` | Global (`670163018229`) | Least-privilege per-Lambda runtime roles & Step Functions role (bounded by `PermissionsBoundary`) | `$0` (IAM has no charge) | Destroyed with stack |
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

# 3. Local build, unit/mocked-integration tests, and fail-closed strict CDK CloudFormation synthesis
cd party
npm run build
npm test
npx cdk synth --strict -c stage=sandbox -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary
npx cdk synth --strict -c stage=demo -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary

# 4. Read-only IAM bootstrap, boundary existence, and pre-existing role preflight (STOP if any check fails)
npm run preflight -- --account 670163018229 --region ap-south-1 --profile <AWS_LOGIN_PROFILE> --boundary-arn arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary

# Equivalent direct read-only AWS CLI checks (also zero mutations):
# - Confirm AdministratorAccess is NOT attached to cfn-exec-role:
aws iam list-attached-role-policies --role-name cdk-hnb659fds-cfn-exec-role-670163018229-ap-south-1 --profile <AWS_LOGIN_PROFILE>
# - Confirm customer-managed runtime boundary exists:
aws iam get-policy --policy-arn arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary --profile <AWS_LOGIN_PROFILE>
# - Inspect pre-existing SecretSanta-*-Party-* roles (M-1; NEVER delete/modify automatically):
aws iam list-roles --query "Roles[?starts_with(RoleName, 'SecretSanta-')].RoleName" --profile <AWS_LOGIN_PROFILE>
#   For each returned role name:
aws iam get-role --role-name <ROLE_NAME> --query "Role.[RoleName,PermissionsBoundary.PermissionsBoundaryArn]" --profile <AWS_LOGIN_PROFILE>

# 5. Compare local templates against live AWS stacks (only after initial deploy exists)
npx cdk diff --all -c stage=sandbox -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary --profile <AWS_LOGIN_PROFILE>
```

> **IMPORTANT VERIFICATION BOUNDARY:** Passing `npm run preflight` and local `cdk synth` is a **prerequisite check only** — it does **not** prove live AWS runtime IAM enforcement until live sandbox tests execute against AWS. If `list-attached-role-policies` or `npm run preflight` detects `AdministratorAccess` on `cdk-hnb659fds-cfn-exec-role-670163018229-ap-south-1`, **STOP hardened deployment immediately**.

---

## 3. Phase B — RESOURCE-CHANGING Deployment Commands *(Require Explicit Approval)*

### Step B1: One-Time Hardened Option A CDK Bootstrap (`ap-south-1`)
- **What it does:** Creates `CDKToolkit` CloudFormation stack, encrypted S3 assets bucket (`cdk-*-assets-670163018229-ap-south-1`), SSM version param, and CDK bootstrap IAM roles **without** attaching `AdministratorAccess` to `cfn-exec-role`.
- **CRITICAL WARNING:** **Never run bare `cdk bootstrap aws://670163018229/ap-south-1` for hardened deployments.** Omitting `--cloudformation-execution-policies` silently attaches `arn:aws:iam::aws:policy/AdministratorAccess` to `cdk-hnb659fds-cfn-exec-role`. Always run `npm run preflight` immediately after bootstrap to confirm `AdministratorAccess` is absent.
- **Requires:** Explicit approval + `SecretSantaPartyCfnExecPolicy` and `SecretSantaPartyRuntimeBoundary` already created in Account `670163018229`.

```powershell
cd party
npx cdk bootstrap aws://670163018229/ap-south-1 --cloudformation-execution-policies arn:aws:iam::670163018229:policy/SecretSantaPartyCfnExecPolicy --profile <AWS_LOGIN_PROFILE>
```

### Step B2: Deploy Bounded Sandbox Stacks (`stage=sandbox`)
- **What it does:** Creates/updates `SecretSanta-sandbox-Party-Data` (2 on-demand DynamoDB tables with `DESTROY` policy) and `SecretSanta-sandbox-Party-Realtime` (10 Lambdas + Step Functions timer whose **11 service roles all carry `SecretSantaPartyRuntimeBoundary`**, WebSocket API `prod` stage, 2 `AWS_IAM` Function URLs, 12 `7d` CloudWatch LogGroups).
- **Requires:** Explicit approval + `npm run preflight` passing (`AdministratorAccess` absent, `SecretSantaPartyRuntimeBoundary` exists, zero pre-existing unbounded `SecretSanta-*-Party-*` roles).

```powershell
cd party
npx cdk deploy --all -c stage=sandbox -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary -c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN> --profile <AWS_LOGIN_PROFILE>
```

- **Emergency Sandbox Unbounded Opt-In *(Not Hardened — Explicit Owner Exception Only)*:** Only if intentionally testing an isolated sandbox before creating Option A policies under explicit owner approval, pass `-c allowUnboundedSandbox=true` instead of `-c permissionsBoundaryArn=...`. `stage=demo` **strictly prohibits** `allowUnboundedSandbox=true`.

### Step B3: Deploy Bounded Demo Stacks (`stage=demo`)
*(Deploy `stage=demo` ONLY after all live sandbox tests in [testing/live-aws-validation-plan.md](testing/live-aws-validation-plan.md) pass and cross-account roles are verified. `stage=demo` enforces `permissionsBoundaryArn`, `DeletionProtectionEnabled: true`, `RemovalPolicy.RETAIN` on DynamoDB tables, and `30d` retained logs.)*

```powershell
cd party
npx cdk deploy --all -c stage=demo -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary -c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN> --profile <AWS_LOGIN_PROFILE>
```

---

## 4. Phase C — Post-Deployment Read-Only & Safe Smoke Verification

```powershell
# [READ-ONLY] Inspect CloudFormation stack outputs (WebSocketUrl, CreatePartyUrl, LeaderboardUrl, RuntimePermissionsBoundaryArn, AllowedPartyCallers)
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

- **Sandbox Code Rollback:** Revert the commit in Git -> re-run `npm test` -> `npx cdk deploy --all -c stage=sandbox -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary --profile <AWS_LOGIN_PROFILE>`.
- **Sandbox Teardown (`RESOURCE-CHANGING`):** `npx cdk destroy SecretSanta-sandbox-Party-Realtime SecretSanta-sandbox-Party-Data -c stage=sandbox -c region=ap-south-1 -c permissionsBoundaryArn=arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary --profile <AWS_LOGIN_PROFILE>` cleanly deletes all sandbox resources (`RemovalPolicy.DESTROY`).
- **Demo Protection Note:** `SecretSanta-demo-Party-Data` cannot be deleted by `cdk destroy` while `DeletionProtectionEnabled: true` is active and retains its DynamoDB tables and logs intentionally to safeguard live event scores.
