# Account C — Deployment Readiness Runbook

**Component:** `party/` (Live Reveal Party) | **AWS Account:** `670163018229` | **Region:** `ap-south-1`  
**Important:** This repository contains **zero deployed AWS resources** today. Every resource-changing command below requires Prasannaa's explicit approval and **must not** run under `root`.

---

## 1. Pre-Deployment Gates (Human Action Required Before Deploying)

1. **Merge Prerequisite PRs:**
   - Merge PR #15 (`fix/party-finalization-reliability`) for H-1/M-1/M-2 finalization reliability.
   - Merge the separate Account C region PR (`chore/account-c-region-ap-south-1`) so `party/cdk.json` defaults `region` to `ap-south-1` and `docs/integration-contracts.md` records `ap-south-1`.
2. **Non-Root IAM Deployment Identity:** Set up MFA on `root`, create `SecretSantaPartyDeployRole` + non-root MFA STS source profile `<NON_ROOT_PROFILE>` per [security/deployment-permissions-design.md](security/deployment-permissions-design.md).
3. **AWS Budgets & Cost Alerts:** Create the `$10.00/mo` budget (`50%`/`80%`/`100%` actual + `100%` forecast alerts) per [security/aws-budget-and-cost-plan.md](security/aws-budget-and-cost-plan.md).
4. **Teammate Inputs:** Obtain `<ACCOUNT_A_REVEAL_ROLE_ARN>` (and Unity `GET /leaderboard` auth decision) per [security/cross-account-access.md](security/cross-account-access.md).

---

## 2. Phase A — READ-ONLY Pre-Flight Commands

Safe to run at any time; modifies **zero** AWS resources:

```powershell
# 1. Verify active CLI identity is NOT root (must return your non-root IAM user/assumed role in 670163018229)
aws sts get-caller-identity --profile <NON_ROOT_PROFILE>

# 2. Verify CLI target region configuration (expected: ap-south-1)
aws configure get region --profile <NON_ROOT_PROFILE>

# 3. Local build, unit/mocked-integration tests, and strict CDK CloudFormation synthesis
cd party
npm run build
npm test
npx cdk synth --strict -c region=ap-south-1

# 4. Compare local templates against live AWS stacks (only after initial deploy exists)
npx cdk diff --all -c stage=sandbox -c region=ap-south-1 --profile <NON_ROOT_PROFILE>
```

---

## 3. Phase B — RESOURCE-CHANGING Deployment Commands *(Require Explicit Approval)*

### Step B1: One-Time CDK Bootstrap (`ap-south-1`)
- **What it does:** Creates `CDKToolkit` CloudFormation stack, encrypted S3 assets bucket (`cdk-*-assets-670163018229-ap-south-1`), SSM version param, and CDK bootstrap IAM roles.
- **Potential cost:** Typically `< $0.05/mo` S3 asset storage unless KMS/ECR images are added (this project uploads small Lambda zips only, no Docker images).
- **Requires:** Explicit approval + either initial one-time bootstrap privilege or custom `--cloudformation-execution-policies` referencing `SecretSantaPartyCfnExecPolicy`.

```powershell
cd party
npx cdk bootstrap aws://670163018229/ap-south-1 --profile <NON_ROOT_PROFILE>
```

### Step B2: Deploy Sandbox Stacks (`stage=sandbox`)
- **What it does:** Creates/updates `SecretSanta-sandbox-Party-Data` (2 on-demand DynamoDB tables with `DESTROY` policy) and `SecretSanta-sandbox-Party-Realtime` (10 Lambdas, WebSocket API `prod` stage, Step Functions Standard timer, 2 `AWS_IAM` Function URLs, 12 `7d` CloudWatch LogGroups).
- **Potential cost:** Usage-based pay-per-request (near `$0` while idle; monitor via `$10` AWS Budget).
- **Requires:** Explicit approval. Omit `-c callerRoleArns=` only for isolated sandbox smoke tests; pass `-c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN>` once provided by Deeraj/Agneay.

```powershell
cd party
npx cdk deploy --all -c stage=sandbox -c region=ap-south-1 -c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN> --profile <NON_ROOT_PROFILE>
```

*(Deploy `stage=demo` ONLY after all live sandbox tests in [testing/live-aws-validation-plan.md](testing/live-aws-validation-plan.md) pass and cross-account roles are verified. Remember `stage=demo` enables `DeletionProtectionEnabled: true` & `RemovalPolicy.RETAIN` on DynamoDB tables and `30d` retained logs.)*

---

## 4. Phase C — Post-Deployment Read-Only & Safe Smoke Verification

```powershell
# [READ-ONLY] Inspect CloudFormation stack outputs (WebSocketUrl, CreatePartyUrl, LeaderboardUrl, AllowedPartyCallers)
aws cloudformation describe-stacks --stack-name SecretSanta-sandbox-Party-Realtime --region ap-south-1 --profile <NON_ROOT_PROFILE> --query "Stacks[0].Outputs"

# [READ-ONLY] Inspect Table TTL & BillingMode
aws dynamodb describe-time-to-live --table-name SecretSanta-sandbox-Party-State --region ap-south-1 --profile <NON_ROOT_PROFILE>

# [RESOURCE-CHANGING IN SANDBOX] Synthetic SigV4 & WebSocket smoke checks (small usage cost)
cd party
npx tsx scripts/sigv4-test.ts <CreatePartyUrl> <LeaderboardUrl>
npx tsx scripts/seed-party.ts --group g-smoke-1 --users "u-smoke-1,u-smoke-2" --write-aws --table SecretSanta-sandbox-Party-State --region ap-south-1 --profile <NON_ROOT_PROFILE>
```

---

## 5. Rollback & Cleanup Considerations

- **Sandbox Code Rollback:** Revert the commit in Git -> re-run `npm test` -> `npx cdk deploy --all -c stage=sandbox -c region=ap-south-1`.
- **Sandbox Teardown (`RESOURCE-CHANGING`):** `npx cdk destroy SecretSanta-sandbox-Party-Realtime SecretSanta-sandbox-Party-Data -c stage=sandbox -c region=ap-south-1 --profile <NON_ROOT_PROFILE>` cleanly deletes all sandbox resources (`RemovalPolicy.DESTROY`).
- **Demo Protection Note:** `SecretSanta-demo-Party-Data` cannot be deleted by `cdk destroy` while `DeletionProtectionEnabled: true` is active and retains its DynamoDB tables and logs intentionally to safeguard live event scores.
