# Account C — Cross-Account Access & Caller Role ARN Contract

**Account C (Party):** `670163018229` | **Region:** `ap-south-1` (Asia Pacific — Mumbai)  
**Caller Account A (Host / Reveal Workflow):** Agneay & Deeraj (`backend/` & `backend/reveal/`)  
**Safety Status:** **No Account A ARN invented or configured yet.** Without `-c callerRoleArns=...`, both Function URLs allow same-account IAM invocation only (`none (same-account IAM only)`).

---

## 1. Cross-Account Invocation Surface (`party/lib/constructs/party-api.ts`)

| Endpoint | Function | Function URL AuthType | Intended Caller | Context Parameter |
| --- | --- | --- | --- | --- |
| `POST /party` | `CreatePartyFn` | **`AWS_IAM`** *(never `NONE`)* | Account A Reveal Step Functions / Lambda role (`backend/reveal/`) | `-c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN>` |
| `GET /leaderboard?groupId=...` | `LeaderboardFn` | **`AWS_IAM`** *(never `NONE`)* | Either Account A AppSync proxy role **OR** Unity Cognito Identity Pool IAM role *(team decision pending)* | `-c leaderboardCallerRoleArns=<OPTIONAL_ROLE_ARN>` *(defaults to `callerRoleArns` if unset)* |

---

## 2. Trust, Signing & Validation Rules

1. **Trusted Principals (`ArnPrincipal` only):**
   - [party/lib/config.ts](../../lib/config.ts) accepts comma-separated IAM role ARNs (`callerRoleArns` and `leaderboardCallerRoleArns`) and validates every entry against `/^arn:aws[a-z-]*:iam::\d{12}:role\/.+$/`.
   - The unsafe account-wide `AccountPrincipal` fallback was **removed** in PR #12; `party-api.ts` grants **both** `lambda:InvokeFunctionUrl` (`functionUrlAuthType: AWS_IAM`) and `lambda:InvokeFunction` exclusively to those exact role ARNs (`0` wildcard `*` principals).
2. **SigV4 Signing Region:**
   - Even though Account A lives in **`us-east-1`**, Account C lives in **`ap-south-1`**.
   - Every SigV4 request sent by Account A to `<id>.lambda-url.ap-south-1.on.aws` **must** sign with service `lambda` and region **`ap-south-1`**.
3. **Caller Identity Policy Requirement (in Account A):**
   - In addition to Account C's Lambda resource-based policy, Account A's caller role needs an identity-based policy allowing `lambda:InvokeFunctionUrl` (and `lambda:InvokeFunction`) on Account C's Function ARN(s) in `ap-south-1`.

---

## 3. Post-Deployment Authorization Testing (Sandbox Only)

After deploying `SecretSanta-sandbox-Party-Realtime` with `-c callerRoleArns=<ACCOUNT_A_REVEAL_ROLE_ARN>`:
- Unsigned `GET`/`POST` to `<CreatePartyUrl>` or `<LeaderboardUrl>` **must return `403 Forbidden`**.
- Same-account SigV4 smoke check (using `party/scripts/sigv4-test.ts`, signing for `ap-south-1`) **must return `200 OK`** on both URLs.
- Cross-account test from Account A's reveal role invoking `POST /party` in `ap-south-1` **must return `200 OK`** with `{ gameSessionId, endpoint, expiresAt, playerSessionIds }` (while an unauthorized Account A role **must return `403 Forbidden`**).

---

## 4. Copy-Ready Request Message for Deeraj / Agneay

> Hi `@agneay` / `@deeraj` — Account C (`party/`, Account `670163018229`) is configured for region **`ap-south-1` (Asia Pacific – Mumbai)**, with both `POST /party` and `GET /leaderboard` secured by `AuthType: AWS_IAM` (no account-wide fallback or wildcards).
>
> To bind our cross-account Function URL resource policies without opening broad access, could you please confirm:
> 1. The **exact IAM Role ARN** (`arn:aws:iam::<ACCOUNT_A_ID>:role/<ROLE_NAME>`) in Account A that executes the reveal workflow calling `POST /party`?
> 2. Whether Unity will read `GET /leaderboard` via an **AppSync resolver role in Account A** (if so, please share that role ARN too) or directly via a **Cognito Identity Pool IAM role**.
> 3. Confirmation that Account A's SigV4 signer for the Party API is set to region **`ap-south-1`** and service **`lambda`**.
