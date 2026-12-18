# Account C — Least-Privilege AWS Deployment Identity & Permissions Boundary Design

**Owner:** Prasannaa (Account C — `670163018229`)  
**Target Region:** `ap-south-1` (Asia Pacific — Mumbai)  
**Scope:** Infrastructure deployment for `party/` (`SecretSanta-<stage>-Party-Data`, `SecretSanta-<stage>-Party-Realtime`)  
**Safety Status:** **DESIGN ARTIFACT ONLY.** No IAM user, role, permission set, policy, or permissions boundary has been created in AWS.

---

## 1. Inspected CDK Infrastructure Inventory (`party/`)

From [party/bin/app.ts](../../bin/app.ts), [party/lib/config.ts](../../lib/config.ts), [party/lib/party-data-stack.ts](../../lib/party-data-stack.ts), [party/lib/party-realtime-stack.ts](../../lib/party-realtime-stack.ts), and synthesized `cdk.out/*.template.json`:

| Stack | AWS Resource Type | Count | Resource Names / Purposes |
| --- | --- | --- | --- |
| `SecretSanta-<stage>-Party-Data` | `AWS::DynamoDB::Table` | 2 | `PartyState` (PK/SK, TTL `expiresAt`, `PAY_PER_REQUEST`), `Leaderboard` (`groupId`/`userId`, `PAY_PER_REQUEST`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Lambda::Function` | 10 | `AuthorizerFn`, `ConnectFn`, `DisconnectFn`, `EchoFn`, `SyncFn`, `StartFn`, `TapFn`, `FinalizeFn`, `CreatePartyFn`, `LeaderboardFn` (`nodejs22.x`, `arm64`, `256 MB`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::IAM::Role` | 11 | 10 Lambda execution roles + `RoundTimerStateMachineRole` (names omitted in CDK -> CloudFormation generates `SecretSanta-<stage>-Party-Realtime-*`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::IAM::Policy` | 11 | Least-privilege inline policies per Lambda + `RoundTimer` vended-log/Lambda policy |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Logs::LogGroup` | 12 | 10 Lambda log groups + `AccessLogs` (WebSocket stage) + `TimerLogs` (Step Functions) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Api` | 1 | `SecretSanta-<stage>-Party-WebSocket` (`WEBSOCKET`, `$request.body.action`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Authorizer` | 1 | `ConnectAuthorizer` (`REQUEST`) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Integration` | 6 | Lambda integrations for `$connect`, `$disconnect`, `echo`, `sync`, `start`, `tap` |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Route` | 6 | `$connect`, `$disconnect`, `echo`, `sync`, `start`, `tap` |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::ApiGatewayV2::Stage` | 1 | `prod` (`autoDeploy: true`, `rateLimit: 100`, `burstLimit: 200`, safe access logs) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Lambda::Permission` | 7+ | 6 API Gateway invoke permissions + 1 Authorizer invoke + optional cross-account URL permissions |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::StepFunctions::StateMachine` | 1 | `SecretSanta-<stage>-Party-RoundTimer` (`STANDARD`, `15m` timeout) |
| `SecretSanta-<stage>-Party-Realtime` | `AWS::Lambda::Url` | 2 | `CreatePartyFn` & `LeaderboardFn` URLs (`AuthType: AWS_IAM`) |

*(Zero EC2 instances, VPCs, NAT Gateways, GameLift fleets, or public `AuthType: NONE` Function URLs exist.)*

---

## 2. Credential Model Evaluation (Zero Long-Lived Access Keys)

**Repository & Hackathon Security Rule:** **Never create IAM users or static AWS access keys — not even non-admin ones.** Static keys never belong in repository files, scripts, CI, or local `~/.aws/credentials`.

| Authentication Option | How It Works | Fit & Security Verdict for Account `670163018229` |
| --- | --- | --- |
| **1. `aws login` Browser-Federated CLI Session *(Recommended Primary)*** | Human authenticates via AWS Console Sign-In (with MFA enforced on the sign-in identity); `aws login --profile <AWS_LOGIN_PROFILE>` caches short-lived federated credentials via AWS CLI v2. | **RECOMMENDED.** Zero IAM users, zero access keys, already matches Projects A, C, and D in the new AWS experience (`aws login` works out-of-the-box with temporary credentials). |
| **2. IAM Identity Center / Federated Assumed Role (OIDC or SSO)** | Human/CI obtains temporary STS credentials by authenticating to AWS IAM Identity Center or an external OIDC provider and assuming a bounded deployment role (`SecretSantaPartyDeployRole`). | **RECOMMENDED IF MULTI-USER OR CI IS ADDED LATER.** Requires no IAM users or access keys; attach [deployment-role-permissions-boundary.json](deployment-role-permissions-boundary.json) to cap the role. Unnecessary setup overhead for a single-owner hackathon project where `aws login` already issues short-lived sessions. |
| **3. Dedicated IAM User + Access Keys** | Create an IAM user with static `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` to call STS `AssumeRole`. | **PROHIBITED / REJECTED.** Violates the repository's zero-access-key rule, creates unnecessary human IAM management outside AWS's built-in Sign-In, and introduces static key leakage risk. |

---

## 3. Permissions Boundary Architecture (Why Two Boundaries Are Needed)

Applying a permissions boundary only to the **deployer identity** does **not** constrain IAM roles created by **CloudFormation**! Therefore, two distinct boundaries are defined:

1. **Deployer Role Boundary (`SecretSantaPartyDeployerBoundary`) — [deployment-role-permissions-boundary.json](deployment-role-permissions-boundary.json):**
   - **Target:** An assumed human or CI deployment role (if federated/SSO role assumption is used instead of direct `aws login`).
   - **Maximum Ceiling:** `sts:AssumeRole` strictly on `cdk-hnb659fds-{deploy,file-publishing,image-publishing,lookup}-role-670163018229-ap-south-1`, read-only CloudFormation inspection on `SecretSanta-*-Party-*` / `CDKToolkit`, `sts:GetCallerIdentity`, and optional sandbox Lambda smoke invocation (`SecretSanta-sandbox-Party-*`).
   - **Explicitly Denies:** `iam:*` role/user/policy creation or boundary tampering, `iam:PassRole`, and all billing/account/organization administration.

2. **CloudFormation Runtime Role Boundary (`SecretSantaPartyRuntimeBoundary`) — [runtime-permissions-boundary.json](runtime-permissions-boundary.json):**
   - **Target:** Every `SecretSanta-*-Party-*` runtime role created by CDK (`10` Lambda execution roles + `RoundTimerStateMachineRole`).
   - **Why Mandatory for Least-Privilege Execution Policy (PR #17 Review Finding #2):**
     - `SecretSantaPartyCfnExecPolicy` needs `iam:CreateRole`, `iam:PutRolePolicy`, and `iam:PassRole` so CloudFormation can deploy Lambda/Step Functions roles.
     - Without a required boundary on those roles, a modified CloudFormation template could create `arn:aws:iam::670163018229:role/SecretSanta-x-Party-y` containing `Action: "*"` inline permissions and pass it to Lambda — granting effective admin privilege escalation.
   - **Maximum Runtime Ceiling:** Only `ap-south-1` `SecretSanta-*-Party-*` DynamoDB data operations (`GetItem`, `Query`, `PutItem`, `UpdateItem`, `DeleteItem`, `ConditionCheckItem`), WebSocket `prod/@connections/*` `ManageConnections`, `RoundTimer` `states:StartExecution`, `FinalizeFn` invoke, and CloudWatch Logs (`SecretSanta-*-Party-*` + Step Functions vended-log delivery). Explicitly denies `iam:*`, `sts:*`, `cloudformation:*`, `s3:*`, `ec2:*`, billing, and account actions.
   - **Shared Boundary Trade-Off (`M-3`):** Right now all `11` Account C service roles share this single boundary policy so one pre-created customer-managed ARN governs the stack cleanly. As a result, `AllowStepFunctionsVendedLogsInMumbai`, `states:StartExecution`, and `lambda:InvokeFunction` sit inside the *ceiling* for Lambda roles too—though active effective permissions still come from each role's narrow inline policy (all 10 Lambda inline policies grant zero `iam:*`, `sts:*`, `s3:*`, `cloudformation:*`, or `logs:PutResourcePolicy`). Do **not** split automatically for the hackathon; if stricter separation is desired post-hackathon, split into `SecretSantaPartyLambdaBoundary` (for the 10 Lambda roles, removing `logs:PutResourcePolicy` / `DescribeLogGroups` `*` / `StartExecution` from non-Start Lambdas) and `SecretSantaPartySfnBoundary` (for `RoundTimerStateMachineRole`).

---

## 4. Boundary Enforcement & Anti-Escalation Rules (`deployment-policy-draft.json`)

Updated inside `cloudFormationExecutionPolicy_SecretSantaPartyCfnExecPolicy` ([deployment-policy-draft.json](deployment-policy-draft.json)):

| IAM Action Group | Allowed Target Scope | Required Condition / Restriction | Escalation / Bypass Prevented |
| --- | --- | --- | --- |
| `iam:CreateRole`, `iam:PutRolePolicy`, `iam:DeleteRolePolicy` | `arn:aws:iam::670163018229:role/SecretSanta-*-Party-*` | **`ArnEquals: { "iam:PermissionsBoundary": "arn:aws:iam::670163018229:policy/<RUNTIME_PERMISSIONS_BOUNDARY_NAME>" }`** | Blocks creating any role or editing inline policies on any role that lacks `SecretSantaPartyRuntimeBoundary`. |
| `iam:AttachRolePolicy`, `iam:DetachRolePolicy` | `arn:aws:iam::670163018229:role/SecretSanta-*-Party-*` | **`ArnEquals` on BOTH `iam:PolicyARN == .../AWSLambdaBasicExecutionRole` AND `iam:PermissionsBoundary == .../<RUNTIME_PERMISSIONS_BOUNDARY_NAME>`** | Prevents attaching `AdministratorAccess` or any other managed policy, and blocks attaching even basic logs policy to an unbounded role. |
| `iam:GetRole`, `iam:GetRolePolicy`, `iam:DeleteRole`, `iam:TagRole`, `iam:UntagRole` | `arn:aws:iam::670163018229:role/SecretSanta-*-Party-*` | Role prefix scoped (`SecretSanta-*-Party-*`); cannot add/modify permissions | Kept separate because AWS IAM `GetRole`/`TagRole`/`DeleteRole` do not evaluate `iam:PermissionsBoundary`. |
| `iam:PassRole` | `arn:aws:iam::670163018229:role/SecretSanta-*-Party-*` | **`StringEquals: { "iam:PassedToService": ["lambda.amazonaws.com", "states.amazonaws.com"] }`** | Cannot pass CDK bootstrap/admin roles or pass roles to EC2/ECS/IAM/Glue; only bounded party roles created under the policy above can be passed. |
| **Explicit `Deny` Statement** | `*` | Always denies `iam:DeleteRolePermissionsBoundary`, `iam:PutRolePermissionsBoundary`, `iam:UpdateAssumeRolePolicy`, `iam:CreatePolicy*`, `iam:DeletePolicy*`, `iam:SetDefaultPolicyVersion`, `iam:CreateUser*`, `iam:CreateAccessKey`, `iam:PutUserPolicy`, `iam:AttachUserPolicy`, and all billing/account/org APIs | Prevents stripping or swapping the permissions boundary after creation, mutating trust policies on existing roles, modifying boundary policy documents, or creating IAM users/access keys. |

> **Important Cross-Check on Pre-Existing Unbounded Roles (`M-1`):** AWS IAM's `iam:PassRole` **does not evaluate `iam:PermissionsBoundary` on the passed role ARN**. Therefore, even with `SecretSantaPartyCfnExecPolicy` blocking creation of new unbounded roles, a modified template could still pass an *already-existing* unbounded `SecretSanta-*-Party-*` role if one was created previously (e.g., from an earlier unbounded sandbox deploy).
> - **Required Read-Only Pre-Deploy Audit (Do Not Auto-Delete/Modify):**
>   Run `npm run preflight -- --account 670163018229 --region ap-south-1 --profile <AWS_LOGIN_PROFILE> --boundary-arn arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary` (or `aws iam list-roles` + `aws iam get-role`) before every hardened deploy. Never delete or modify discovered roles without explicit owner authorization.

---

## 5. CDK Bootstrap Posture & Hardened Option A Procedure (`H-2`)

**Hardened Policy Standard:** Hardened Account C deployments require **Option A** (customer-managed `SecretSantaPartyCfnExecPolicy` + pre-created `SecretSantaPartyRuntimeBoundary`). **Never use a bare `cdk bootstrap` command as the hardened procedure**, because omitting `--cloudformation-execution-policies` silently attaches `arn:aws:iam::aws:policy/AdministratorAccess` to `cdk-hnb659fds-cfn-exec-role`.

### Required Option A Setup & Preflight Sequence
1. **Pre-Create Customer-Managed IAM Policies First (Owner Console/Admin Action):**
   - `SecretSantaPartyRuntimeBoundary` from [runtime-permissions-boundary.json](runtime-permissions-boundary.json)
   - `SecretSantaPartyCfnExecPolicy` from [deployment-policy-draft.json](deployment-policy-draft.json) (replacing `<RUNTIME_PERMISSIONS_BOUNDARY_NAME>` with `SecretSantaPartyRuntimeBoundary`).
2. **Bootstrap Explicitly With Custom Execution Policy (No Silent `AdministratorAccess`):**
   ```powershell
   npx cdk bootstrap aws://670163018229/ap-south-1 --cloudformation-execution-policies arn:aws:iam::670163018229:policy/SecretSantaPartyCfnExecPolicy --profile <AWS_LOGIN_PROFILE>
   ```
3. **Verify Bootstrap Role Read-Only Before Every Hardened Deploy:**
   ```powershell
   npm run preflight -- --account 670163018229 --region ap-south-1 --profile <AWS_LOGIN_PROFILE> --boundary-arn arn:aws:iam::670163018229:policy/SecretSantaPartyRuntimeBoundary
   ```
   This script **fails closed** if `arn:aws:iam::aws:policy/AdministratorAccess` is attached to `cdk-hnb659fds-cfn-exec-role-670163018229-ap-south-1`, if `SecretSantaPartyCfnExecPolicy` or `SecretSantaPartyRuntimeBoundary` is missing, or if pre-existing unbounded `SecretSanta-*-Party-*` roles exist. *(Note: preflight checks are a prerequisite only, not proof of live runtime enforcement.)*
4. **Fail-Closed CDK Enforcement (Implemented in PR #19 + `fix/account-c-deployment-fail-closed`):**
   - [party/lib/config.ts](../../lib/config.ts) requires `-c permissionsBoundaryArn=...` (matching configured `account`, rejecting AWS-managed policies, wildcards, and malformed paths) and applies `PermissionsBoundary.of(scope).apply(...)` at stack scope in [party/lib/permissions-boundary.ts](../../lib/permissions-boundary.ts).
   - `stage=demo` strictly rejects missing boundaries and prohibits `allowUnboundedSandbox=true`. An explicit `-c allowUnboundedSandbox=true` opt-in exists solely for emergency isolated sandbox testing.
- **CDK Bootstrap Role Treatment:**
  - `cdk-hnb659fds-cfn-exec-role`: Must carry **only** `SecretSantaPartyCfnExecPolicy` (no `AdministratorAccess`).
  - `cdk-hnb659fds-deploy-role`, `file-publishing-role`, `lookup-role`: Auto-created by `cdk bootstrap` scoped to Account `670163018229` S3 assets/SSM/CloudFormation handoff; unaffected by stack-scoped `applyRuntimePermissionsBoundary`.

---

## 6. Deployment & Runtime Permission Matrix (`ap-south-1`, `670163018229`)

1. **Human Workstation Session (`aws login --profile <AWS_LOGIN_PROFILE>`):** Uses short-lived federated credentials directly (or `SecretSantaPartyDeployRole` capped by [deployment-role-permissions-boundary.json](deployment-role-permissions-boundary.json) if a delegated role is used). Zero access keys.
2. **CloudFormation Execution Boundary (`SecretSantaPartyCfnExecPolicy`):** Scoped to `SecretSanta-*-Party-*` CloudFormation, DynamoDB, Lambda, Step Functions, CloudWatch LogGroups (`ap-south-1`), `cdk-hnb659fds-*` S3/SSM bootstrap artifacts, API Gateway v2 `::/apis*`, and bounded `SecretSanta-*-Party-*` IAM roles.
3. **Lambda & Step Functions Runtime Identities:** 11 synthesized runtime roles audited in [runtime-iam-audit.md](runtime-iam-audit.md), further capped by [runtime-permissions-boundary.json](runtime-permissions-boundary.json). Zero `CloudFormation`, `IAM`, `S3`, `Budgets`, or billing permissions.

---

## 7. Known Policy Limitations (Honest Assessment)

1. **Pre-Creation Boundary Dependency:** CDK applies `ManagedPolicy.fromManagedPolicyArn` at stack scope (`party/lib/permissions-boundary.ts`) and enforces `permissionsBoundaryArn` fail-closed (`party/lib/config.ts`). Because `SecretSantaPartyCfnExecPolicy` denies `iam:CreatePolicy`, `SecretSantaPartyRuntimeBoundary` must already exist in Account `670163018229` IAM prior to `cdk deploy`.
2. **API Gateway v2 Resource ARNs:** `apigateway:POST /apis` uses `arn:aws:apigateway:ap-south-1::/apis*` and `::/tags*` because the API ID is generated by AWS at deploy time; locked to `ap-south-1`.
3. **CloudWatch `logs:DescribeLogGroups`:** Requires `Resource: "*"` in AWS IAM; locked to `ap-south-1`.
4. **IAM Global Endpoint:** IAM control-plane actions use `arn:aws:iam::670163018229:...` (empty region field), so `aws:RequestedRegion: "ap-south-1"` is applied to all regional services (DynamoDB, Lambda, Step Functions, API Gateway, Logs, CloudFormation, S3, SSM) and omitted from global IAM statements so CloudFormation does not fail `AccessDenied` on `us-east-1` IAM endpoints.
5. **Initial `cdk bootstrap`:** Creating the bootstrap S3 bucket, SSM parameter, and bootstrap IAM roles requires one-time bootstrap privilege by the account owner using `aws login`.

---

## 8. Secure Temporary-Credential Setup, MFA & Session Revocation (`aws login`)

> **NEVER create IAM users or static access keys.** Use `aws login` federated temporary credentials.

1. **Verify Account MFA:** Confirm MFA is active on your AWS sign-in profile (`Settings` / sign-in security).
2. **Authenticate CLI Using Short-Lived Credentials (`aws login`):**
   ```powershell
   aws login --profile secret-santa-deploy
   # Complete browser sign-in with MFA -> CLI stores short-lived temporary tokens only.
   aws configure set region ap-south-1 --profile secret-santa-deploy
   aws sts get-caller-identity --profile secret-santa-deploy
   ```
3. *(Optional if creating custom execution policy + boundaries manually in Console — Future Owner Action):*
   - **IAM -> Policies -> Create policy** for `SecretSantaPartyRuntimeBoundary` ([runtime-permissions-boundary.json](runtime-permissions-boundary.json)) and `SecretSantaPartyCfnExecPolicy` ([deployment-policy-draft.json](deployment-policy-draft.json) with placeholder replaced).
4. **Credential Expiry & Session Termination / Revocation:**
   - Federated `aws login` tokens are short-lived and expire automatically (re-authenticate via `aws login` when expired; clear cached local SSO/login tokens anytime with `aws logout --profile secret-santa-deploy` or deleting `%USERPROFILE%\.aws\sso\cache` / `%USERPROFILE%\.aws\login`).
   - If a delegated IAM deployment role (`SecretSantaPartyDeployRole`) is ever introduced later, immediately invalidate all active temporary sessions by attaching AWS's `AWSRevokeOlderSessions` condition (`aws:TokenIssueTime < <ISO8601_NOW>`) and inspect **CloudTrail -> Event history** in `ap-south-1` and `us-east-1`.

---

## 9. Static Policy Analysis Summary

All three JSON policy documents ([deployment-policy-draft.json](deployment-policy-draft.json), [deployment-role-permissions-boundary.json](deployment-role-permissions-boundary.json), [runtime-permissions-boundary.json](runtime-permissions-boundary.json)) were analyzed statically:
- **JSON Syntax:** Valid JSON objects following IAM `2012-10-17` schema.
- **Wildcard Principals:** None (no `Principal` blocks in identity/boundary policies; resource policies in CDK use validated `ArnPrincipal` only).
- **Wildcard Resource `*` Audit:** Used exclusively for (a) read-only `sts:GetCallerIdentity`, (b) `logs:DescribeLogGroups` (`ap-south-1` condition) / Step Functions vended log delivery (`ap-south-1` condition — AWS platform requirement), and (c) explicit **`Deny`** guardrails.
- **Privilege Escalation Paths Closed:** `CreateUser`/`CreateAccessKey`/`PutUserPolicy` denied; `CreateRole`/`PutRolePolicy`/`AttachRolePolicy` gated on `iam:PermissionsBoundary`; `DeleteRolePermissionsBoundary`/`PutRolePermissionsBoundary`/`UpdateAssumeRolePolicy`/`CreatePolicyVersion`/`SetDefaultPolicyVersion` explicitly denied; `PassRole` restricted to `SecretSanta-*-Party-*` + `lambda`/`states`.
- **IAM Access Analyzer Status:** **NOT RUN** (no Access Analyzer MCP/non-root read-only profile configured in this local workspace, and no AWS resources created to run live validation).
