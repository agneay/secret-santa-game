# Account C — Least-Privilege AWS Deployment Identity Design

**Owner:** Prasannaa (Account C — `670163018229`)  
**Target Region:** `ap-south-1` (Asia Pacific — Mumbai)  
**Scope:** Infrastructure deployment for `party/` (`SecretSanta-<stage>-Party-Data`, `SecretSanta-<stage>-Party-Realtime`)  
**Safety Status:** **DESIGN ARTIFACT ONLY.** No IAM user, role, permission set, or policy has been created in AWS.

---

## 1. Inspected CDK Infrastructure Inventory (`party/`)

From [party/bin/app.ts](../../bin/app.ts), [party/lib/config.ts](../../lib/config.ts), [party/lib/party-data-stack.ts](../../lib/party-data-stack.ts), [party/lib/party-realtime-stack.ts](../../lib/party-realtime-stack.ts), and synthesized `cdk.out/*.template.json`:

| Stack | AWS Resource Type | Count | Resource Names / Purposes |
| --- | --- | --- | --- |
| `SecretSanta-<stage>-Party-Data` | `AWS::DynamoDB::Table` | 2 | `SecretSanta-<stage>-Party-State` (PK/SK, TTL `expiresAt`, `PAY_PER_REQUEST`), `SecretSanta-<stage>-Party-Leaderboard` (`groupId`/`userId`, `PAY_PER_REQUEST`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Lambda::Function` | 10 | `AuthorizerFn`, `ConnectFn`, `DisconnectFn`, `EchoFn`, `SyncFn`, `StartFn`, `TapFn`, `FinalizeFn`, `CreatePartyFn`, `LeaderboardFn` (`nodejs22.x`, `arm64`, `256 MB`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::IAM::Role` | 11 | 10 Lambda execution roles + `RoundTimerStateMachineRole` |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::IAM::Policy` | 11 | Least-privilege inline policies per Lambda + `RoundTimer` vended-log/Lambda policy |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Logs::LogGroup` | 12 | 10 Lambda log groups + `AccessLogs` (WebSocket stage) + `TimerLogs` (Step Functions) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Api` | 1 | `SecretSanta-<stage>-Party-WebSocket` (`WEBSOCKET`, `$request.body.action`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Authorizer` | 1 | `ConnectAuthorizer` (`REQUEST`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Integration` | 6 | Lambda integrations for `$connect`, `$disconnect`, `echo`, `sync`, `start`, `tap` |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Route` | 6 | `$connect`, `$disconnect`, `echo`, `sync`, `start`, `tap` |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Stage` | 1 | `prod` (`autoDeploy: true`, `rateLimit: 100`, `burstLimit: 200`, safe access logs) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Lambda::Permission` | 7+ | 6 API Gateway invoke permissions + 1 Step Functions/Authorizer invoke + optional cross-account URL permissions |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::StepFunctions::StateMachine` | 1 | `SecretSanta-<stage>-Party-RoundTimer` (`STANDARD`, `15m` timeout) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Lambda::Url` | 2 | `CreatePartyFn` & `LeaderboardFn` URLs (`AuthType: AWS_IAM`) |

*(Note: Zero EC2 instances, VPCs, NAT Gateways, GameLift fleets, or public `NONE` Function URLs exist.)*

---

## 2. Deployment Identity Comparison & Recommendation

| Option | How It Works | Pros | Cons / Fit for Account `670163018229` |
| --- | --- | --- | --- |
| **A. IAM Identity Center (AWS SSO) Permission Set** | Human signs in with MFA -> SSO portal issues short-lived STS credentials. | Best UX for temporary creds; zero long-lived access keys; clean permission boundaries. | Requires IAM Identity Center to be enabled/configured; in the new AWS single-account setup without AWS Organizations, standalone Identity Center setup adds extra administrative overhead. |
| **B. MFA-Gated Dedicated IAM Role Assumed by a Non-Root Identity (Recommended)** | Create a dedicated non-root IAM user (`prasanna-cli-auth`) whose **only** permission is `sts:AssumeRole` with MFA (`aws:MultiFactorAuthPresent: true`) into `SecretSantaPartyDeployRole`. CLI runs `aws sts assume-role` (1-hour temporary STS credentials). | Works in any standalone AWS account without Organizations; enforces MFA on every deployment session; short-lived credentials limit blast radius; easy 1-click key revocation. | Still requires 1 IAM user access key for STS bootstrap (strictly non-admin, useless without MFA + `AssumeRole`). |
| **C. Dedicated IAM User with Direct Long-Lived Programmatic Keys** | Attach deploy policy directly to an IAM user with static access keys in `~/.aws/credentials`. | Fewer setup steps (`1` profile). | Long-lived static credentials carrying CloudFormation/IAM permissions remain risky if leaked on disk. |

**Recommendation for Account C:** **Option B** (or **Option A** if IAM Identity Center is already active in AWS Settings). Never deploy with `arn:aws:iam::670163018229:root` and never grant broad `AdministratorAccess` to the developer CLI identity.

---

## 3. Separation of Deployment vs. Runtime Permissions

1. **Deployment Identity (`SecretSantaPartyDeployRole` + CDK Bootstrap Execution Role):** Runs *only* during `cdk bootstrap` / `cdk deploy` / `cdk destroy` / smoke testing from Prasannaa's workstation.
2. **Lambda & Step Functions Runtime Roles:** Created inside CloudFormation per Lambda function (`runtime-iam-audit.md`). They have **zero** CloudFormation, IAM creation, billing, or bootstrap permissions.
3. **Why CDK v2 Has Two Layers:**
   In CDK v2, `cdk deploy` does not call DynamoDB/Lambda/APIGW APIs directly from the user's laptop. Instead:
   - **Caller Identity (Laptop CLI):** Assumes CDK bootstrap roles (`cdk-hnb659fds-lookup-role`, `deploy-role`, `file-publishing-role`, `image-publishing-role`) in `ap-south-1`.
   - **CDK Bootstrap `cfn-exec-role`:** AWS CloudFormation assumes `arn:aws:iam::670163018229:role/cdk-hnb659fds-cfn-exec-role-670163018229-ap-south-1` to create/update the resources listed in Section 1.
   - **Critical Limitation of Default CDK Bootstrap:** By default, `cdk bootstrap` attaches `arn:aws:iam::aws:policy/AdministratorAccess` to `cfn-exec-role`. To enforce true least privilege on Account C, supply a custom execution policy ARN (`cdk bootstrap --cloudformation-execution-policies arn:aws:iam::670163018229:policy/SecretSantaPartyCfnExecPolicy`) drafted in [deployment-policy-draft.json](deployment-policy-draft.json).

---

## 4. Deployment Permission Matrix (`ap-south-1`, Account `670163018229`)

### Layer 1: Human/Workstation Caller (`SecretSantaPartyDeployRole`)

| Action | Resource Scope | Why Needed | CDK Operation | Can Restrict Further? |
| --- | --- | --- | --- | --- |
| `sts:AssumeRole` | `arn:aws:iam::670163018229:role/cdk-hnb659fds-*-670163018229-ap-south-1` | CDK CLI assumes bootstrap lookup, file-publish, and deploy roles. | `cdk synth` (lookup), `cdk deploy`, `cdk diff`, `cdk destroy` | Already locked to `670163018229`, qualifier `hnb659fds`, region `ap-south-1`. |
| `cloudformation:DescribeStacks`, `DescribeStackEvents`, `GetTemplate`, `ListStackResources` | `arn:aws:cloudformation:ap-south-1:670163018229:stack/SecretSanta-*-Party-*/*`, `.../CDKToolkit/*` | Read stack outputs and monitor deployment events read-only. | `cdk diff`, `cdk deploy`, post-deploy inspection | Strictly read-only, stack-prefix scoped. |
| `sts:GetCallerIdentity` | `*` *(required by AWS IAM)* | Verify non-root identity before deploy. | Pre-deploy verification | Cannot narrow ARN (`sts:GetCallerIdentity` ignores Resource). |
| **Test-only (sandbox)** `lambda:InvokeFunctionUrl`, `lambda:InvokeFunction` | `arn:aws:lambda:ap-south-1:670163018229:function:SecretSanta-sandbox-Party-*` | Run local `sigv4-test.ts` smoke test against sandbox Function URLs. | Post-deploy SigV4 smoke check | Separate or omit from CI; scoped to `sandbox` only. |

### Layer 2: CloudFormation Execution Policy (`SecretSantaPartyCfnExecPolicy`)

| Service | IAM Actions | Resource ARN Scope | Reason & CDK Resource | Scoping Limitation / Condition |
| --- | --- | --- | --- | --- |
| **CloudFormation** | `cloudformation:CreateStack`, `UpdateStack`, `DeleteStack`, `CreateChangeSet`, `ExecuteChangeSet`, `DeleteChangeSet`, `Describe*`, `GetTemplate` | `arn:aws:cloudformation:ap-south-1:670163018229:stack/SecretSanta-*-Party-*/*` | Orchestrate Data and Realtime stacks. | Stack name pattern + `ap-south-1` condition. |
| **SSM Parameter Store** | `ssm:GetParameter` | `arn:aws:ssm:ap-south-1:670163018229:parameter/cdk-bootstrap/hnb659fds/version` | CDK checks bootstrap version before deploy. | Read-only single parameter. |
| **S3 Assets** | `s3:GetObject`, `s3:ListBucket` | `arn:aws:s3:::cdk-hnb659fds-assets-670163018229-ap-south-1`, `.../*` | CloudFormation reads bundled Lambda zip assets. | Read-only single bucket. |
| **DynamoDB** | `dynamodb:CreateTable`, `UpdateTable`, `DeleteTable`, `DescribeTable`, `DescribeTimeToLive`, `UpdateTimeToLive`, `UpdateContinuousBackups`, `DescribeContinuousBackups`, `TagResource`, `UntagResource`, `ListTagsOfResource` | `arn:aws:dynamodb:ap-south-1:670163018229:table/SecretSanta-*-Party-*` | Manage `PartyState` (TTL) and `Leaderboard` (demo PITR). | No `PutItem`/`Scan`/`Query` data access needed by CloudFormation. |
| **Lambda** | `lambda:CreateFunction`, `DeleteFunction`, `GetFunction*`, `UpdateFunctionCode`, `UpdateFunctionConfiguration`, `AddPermission`, `RemovePermission`, `CreateFunctionUrlConfig`, `UpdateFunctionUrlConfig`, `DeleteFunctionUrlConfig`, `GetFunctionUrlConfig`, `TagResource`, `UntagResource`, `PublishVersion` | `arn:aws:lambda:ap-south-1:670163018229:function:SecretSanta-*-Party-*` | Deploy all 10 Node.js 22 Lambdas, URLs, and invoke permissions. | Restricted to `SecretSanta-*-Party-*` in `ap-south-1`; zero `lambda:InvokeFunction` needed by CFN except custom-resource publish outputs (`cdk-*-PublishOutputFn`!). *(Note: cross-stack `Fn::GetStackOutput` uses `cloudformation` / custom resource or exports — see Section 5.)* |
| **API Gateway v2** | `apigateway:GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `TagResource` | `arn:aws:apigateway:ap-south-1::/apis*`, `arn:aws:apigateway:ap-south-1::/tags*` | Create WebSocket API, routes, stage, integrations, authorizer. | API Gateway v2 REST ARN uses `::/apis*` (API ID not known pre-deploy); lock to `ap-south-1`. |
| **Step Functions** | `states:CreateStateMachine`, `UpdateStateMachine`, `DeleteStateMachine`, `DescribeStateMachine`, `ValidateStateMachineDefinition`, `TagResource`, `UntagResource` | `arn:aws:states:ap-south-1:670163018229:stateMachine:SecretSanta-*-Party-*` | Deploy `RoundTimer` Standard state machine. | Exact `stateMachine` prefix in `ap-south-1`. |
| **CloudWatch Logs** | `logs:CreateLogGroup`, `DeleteLogGroup`, `PutRetentionPolicy`, `DeleteRetentionPolicy`, `DescribeLogGroups`, `TagResource`, `UntagResource` | `arn:aws:logs:ap-south-1:670163018229:log-group:/aws/lambda/*`, `...:log-group:SecretSanta-*-Party-*`, `*` (`DescribeLogGroups`) | Create 12 explicit LogGroups (`7d` / `30d` retention). | **Limitation:** `logs:DescribeLogGroups` requires `*` in AWS IAM; CDK auto-generated LogGroup names use stack logical prefixes (`SecretSanta-*`). |
| **IAM Roles & Policies** | `iam:CreateRole`, `DeleteRole`, `GetRole`, `PutRolePolicy`, `DeleteRolePolicy`, `GetRolePolicy`, `TagRole`, `UntagRole`, `AttachRolePolicy`, `DetachRolePolicy`, `PassRole` | `arn:aws:iam::670163018229:role/SecretSanta-*-Party-*` | Create 11 runtime roles with inline policies and `AWSLambdaBasicExecutionRole`. | **Critical Guards:** (1) `AttachRolePolicy`/`DetachRolePolicy` conditioned on `iam:PolicyARN == arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole`; (2) `iam:PassRole` conditioned on `iam:PassedToService IN ["lambda.amazonaws.com", "states.amazonaws.com"]`; (3) **Zero** `CreateUser`, `CreateAccessKey`, `PutUserPolicy`, or account/billing actions. |

---

## 5. Known Scoping Limitations (Honest Assessment)
1. **CDK Cross-Stack Outputs Lambda:** Because [party/cdk.json](../../cdk.json) sets `@aws-cdk/core:defaultCrossStackReferences: "weak"` and `PartyDataStack` passes table refs to `PartyRealtimeStack` across stacks, CDK synthesizes `Custom::AWS` / `PublishOutput` Lambda resources inside the stack (`SecretSanta-*-Party-Data-*`) whose Lambda function name uses CDK's generated logical prefix (`SecretSanta-<stage>-Party-*`), so keeping Lambda/IAM ARN prefix `SecretSanta-*-Party-*` covers them cleanly; if CDK generates an unprefixed `Custom::...` function name during `cdk synth`, inspect `RoleName`/`FunctionName` in `cdk.out` before tightening further.
2. **Initial `cdk bootstrap` Is One-Time Privileged Setup:** Running `cdk bootstrap` itself creates S3 buckets, ECR repo, SSM param, and the bootstrap roles (`arn:aws:iam::670163018229:role/cdk-hnb659fds-*`). Rather than giving the deployer permanent `s3:CreateBucket`/`iam:CreateRole` for arbitrary roles, run the one-time `cdk bootstrap` cleanly and use `SecretSantaPartyDeployRole` for all day-to-day deployments.
3. **IAM Global Endpoint:** IAM resources live globally (`Resource` has empty region segment `arn:aws:iam::670163018229:...`); therefore `aws:RequestedRegion: "ap-south-1"` cannot be applied to `iam:*` statements (only regional services). `deployment-policy-draft.json` separates global IAM statements from region-locked `ap-south-1` statements so `iam:*` calls do not fail `AccessDenied`.
4. **CloudWatch `logs:DescribeLogGroups` & API Gateway `/apis*`:** AWS IAM requires `Resource: "*"` for `logs:DescribeLogGroups` and non-deterministic API IDs for `apigateway:POST /apis`.

---

## 6. MFA, Temporary Credentials, Rotation & Revocation
- **MFA Required:** Require `aws:MultiFactorAuthPresent: "true"` in `SecretSantaPartyDeployRole`'s trust policy (`Principal: arn:aws:iam::670163018229:user/<PRASANNA_NON_ROOT_USER>`).
- **Temporary Credentials (`1h` max):** Never save `SecretSantaPartyDeployRole` static keys; configure `~/.aws/config` with `role_arn` + `mfa_serial` + `source_profile` so AWS CLI caches temporary STS tokens only for 1 hour (`DurationSeconds: 3600`).
- **Rotation:** Rotate `source_profile` access keys at most every 30 days (or delete keys completely once the hackathon finishes).
- **Immediate Revocation (Incident Playbook):**
  1. Deactivate/delete the compromised user's access key in **IAM -> Users -> Security credentials**.
  2. Attach `AWSRevokeOlderSessions` (deny all where `aws:TokenIssueTime < now`) to `SecretSantaPartyDeployRole`.
  3. Inspect **CloudTrail -> Event history** in `ap-south-1` (and `us-east-1` for IAM) for unexpected API activity.

---

## 7. Step-by-Step AWS Console Manual Setup Guide *(Future Human Action — Not Executed)*

> **IMPORTANT:** Do not run `cdk deploy` as `arn:aws:iam::670163018229:root`. Perform these steps manually in the AWS Management Console before bootstrapping or deploying `ap-south-1`.

1. **Secure Root Account with MFA (AWS Console -> top-right account menu -> Security credentials):**
   - Under **Multi-factor authentication (MFA)**, assign an authenticator app or hardware MFA device to root (`670163018229`).
   - Verify no active root access keys exist under **Access keys**; delete any unused root access keys and close the root session once Steps 2–5 complete.
2. **Create Customer-Managed Execution Policy `SecretSantaPartyCfnExecPolicy`:**
   - Navigate to **IAM -> Policies -> Create policy -> JSON**.
   - Paste the `SecretSantaPartyCfnExecPolicy` policy document from [deployment-policy-draft.json](deployment-policy-draft.json) (`Resource` ARNs locked to `670163018229` and `ap-south-1`), name it `SecretSantaPartyCfnExecPolicy`, and save.
   -*(Note: for the initial one-time `cdk bootstrap`, either pass `--cloudformation-execution-policies arn:aws:iam::670163018229:policy/SecretSantaPartyCfnExecPolicy` or grant the one-time bootstrap policy cleanly and revoke it immediately afterward.)*
3. **Create Customer-Managed Deploy Caller Policy `SecretSantaPartyDeployCallerPolicy`:**
   - Navigate to **IAM -> Policies -> Create policy -> JSON**.
   - Include only Layer 1 permissions from Section 4 (`sts:AssumeRole` on `arn:aws:iam::670163018229:role/cdk-hnb659fds-*-670163018229-ap-south-1`, `sts:GetCallerIdentity`, read-only CloudFormation stack inspection on `SecretSanta-*-Party-*`, plus sandbox-only test invoke if needed).
4. **Create Non-Root STS Bootstrap IAM User `prasanna-cli-auth`:**
   - Navigate to **IAM -> Users -> Create user**. Name: `prasanna-cli-auth`. Leave **Provide user access to the AWS Management Console** unchecked unless needed for MFA enrollment (or enable console access just long enough to enroll virtual MFA, then remove console password if desired).
   - Attach **only** an inline policy allowing `sts:AssumeRole` on `arn:aws:iam::670163018229:role/SecretSantaPartyDeployRole` **only** when `aws:MultiFactorAuthPresent` is `"true"`.
   - Under **Security credentials -> MFA**, assign a virtual authenticator device to `prasanna-cli-auth` and copy its **MFA Device ARN** (`arn:aws:iam::670163018229:mfa/prasanna-cli-auth`).
5. **Create Assumable Role `SecretSantaPartyDeployRole`:**
   - Navigate to **IAM -> Roles -> Create role -> Custom trust policy**.
   - Trust Principal: `arn:aws:iam::670163018229:user/prasanna-cli-auth`, with `"Condition": { "Bool": { "aws:MultiFactorAuthPresent": "true" } }`.
   - Attach `SecretSantaPartyDeployCallerPolicy` (`MaxSessionDuration: 3600` seconds = 1 hour).
6. **Configure Local Workstation CLI Profile (Never Commit Credentials):**
   - Generate a single IAM access key pair for `prasanna-cli-auth` in the IAM Console and save it under a separate local source profile:
     ```powershell
     aws configure --profile prasanna-mfa-source
     # Enter IAM user Access Key ID, Secret Access Key, region: ap-south-1, output: json
     ```
   - Add the MFA-enforced role profile to `%USERPROFILE%\.aws\config`:
     ```ini
     [profile secret-santa-deploy]
     role_arn = arn:aws:iam::670163018229:role/SecretSantaPartyDeployRole
     source_profile = prasanna-mfa-source
     mfa_serial = arn:aws:iam::670163018229:mfa/prasanna-cli-auth
     region = ap-south-1
     duration_seconds = 3600
     ```
7. **Verify Non-Root Assumed Identity:**
   - Run `aws sts get-caller-identity --profile secret-santa-deploy` -> enter your 6-digit MFA code -> confirm the returned ARN is `arn:aws:sts::670163018229:assumed-role/SecretSantaPartyDeployRole/...` (never `:root`).
