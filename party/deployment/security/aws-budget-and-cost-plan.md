# Account C — AWS Budgets & Cost Control Plan

**AWS Account:** `670163018229`  
**Region:** `ap-south-1` (Asia Pacific — Mumbai)  
**Safety Status:** **PLANNING ONLY — DO NOT CREATE OR MODIFY BUDGETS AUTOMATICALLY.** All creation steps below are manual actions requiring Prasannaa's approval.

---

## 1. Proposed Monthly Budget Guardrail

- **Recommended Budget Amount:** **`$10.00 / month`** (Cost budget, Recurring Monthly, Reset on the 1st).
- **Suitability:** Appropriateness for a serverless hackathon project:
  - Normal development + multi-player load testing on API Gateway WebSockets, Lambda, DynamoDB on-demand, and Step Functions Standard is expected to stay well below `$10.00/month`.
  - A `$10.00` ceiling leaves room for legitimate load testing without noisy false alarms while immediately catching misconfigured loops (e.g., runaway client tap retries or misrouted CloudWatch log volume) before credits erode.
- **Alert Thresholds & Notifications:**
  - **50% Actual (`$5.00`)** -> Early warning email to `<PRASANNA_ALERT_EMAIL>`.
  - **80% Actual (`$8.00`)** -> Pre-cap alert; inspect Cost Explorer & consider pausing load scripts.
  - **100% Actual (`$10.00`)** -> Cap alert; inspect WebSocket throttling/logs immediately.
  - **100% Forecasted (`$10.00`)** -> Predictive spike warning before month-end.
- **Important Note:** AWS Budgets alerts notify only; they do **not** automatically stop resources. Enable **Cost Explorer** and review per-service spend weekly during hackathon standups.

---

## 2. Actual Architecture Cost Drivers & Scaling Risks

| AWS Service | What Generates Charges | Scaling / Risk Scenarios | Built-In Controls in `party/` |
| --- | --- | --- | --- |
| **API Gateway WebSocket** | Per-million inbound/outbound messages + connection minutes (`wss://` idle or active sockets). | High tap frequencies (>4 msg/s), 12+ concurrent sockets left open indefinitely, or broadcast loops across many concurrent parties. | `ProdStage` throttle: **`100 req/s` rate / `200` burst**; Unity client batches every `250 ms`. |
| **AWS Lambda** | Requests + GB-seconds duration (`256 MB` ARM64). | Tight `tap` error loops, runaway reconnect storms, or infinite Step Functions retries. | Bounded timeouts (`10s` routes/API, `15s` finalize), `ARM64` pricing efficiency, Step Functions max attempts (`3` custom). |
| **DynamoDB (`PAY_PER_REQUEST`)** | On-demand Read/Write Request Units + GB stored. | Large `Query` storms or abandoned state items never cleaned up. | **TTL `expiresAt` (`4h`)** evicts transient state automatically; **zero GSIs** (`1x` write amplification). |
| **Step Functions Standard** | State transitions (Wait + Task + Catch/Fail) per round. | Hundreds of rapid back-to-back test rounds or unthrottled retries (`LambdaInvoke` defaults `6` service retries before `3` custom). | `Standard` executes once per 60s round (`~4–5` transitions per round); no idle polling loops. |
| **CloudWatch Logs** | Data ingestion (`$/GB`) + storage (`$/GB-mo`). | Logging raw payloads, verbose debug JSON per `tap`, or keeping `Retain` demo logs unused post-hackathon. | Stage logs omit query strings/headers; Step Functions sets `includeExecutionData: false` & `Level: ERROR`; sandbox retention **`7 days` (`Destroy`)**. |
| **Data Transfer** | Outbound internet GB (`results`/`progress` frames to Unity clients). | Negligible for small JSON `<1 KB` messages across `<=12` players/party. | `MAX_WS_PAYLOAD_BYTES = 1024`. |
| **CDK Bootstrap (`ap-south-1`)** | S3 bucket storing bundled Lambda zips (`~100 KB` total), 1 SSM param. | Leaving unused artifact versions forever. | Tiny (`<5 MB`) S3 asset footprint (~`$0.00–$0.01/mo`). |

---

## 3. Promotional AWS Credits & Billing Reality

- **Eligibility & Scope:** AWS Free Tier promotional credits (e.g., `$100`) apply only to eligible services/usage types and expire on the account's credit expiry date (or immediately if the account joins an AWS Organization). Not every AWS fee or marketplace/tax charge is guaranteed to be covered by promotional credits.
- **No Unchecked Spend Assumption:** Never assume promotional credits cover `$100%` of usage without verification.
- **How to Monitor Credits vs. Actual Billed Cost:**
  - Open **Billing and Cost Management -> Credits** to inspect remaining balance and expiration date.
  - Open **Cost Explorer -> Group by: Service -> Charge type**: toggle **Credits** filter on/off to see both *gross usage* (what would cost without credits) and *net amortized/billed* spend.

---

## 4. `[FUTURE MANUAL ACTION]` AWS Console Spend Limit & Budget Setup (Requires Account Owner Approval)

1. Sign in via AWS Sign-In (`670163018229`, project owner account — **no root access keys, no IAM user keys**).
2. **Set Hard Project Spend Limit (`AWS Settings -> Billing` — Strongest Guard):**
   - In the new AWS Console experience, navigate to **AWS Settings -> Billing** and configure a monthly **Spend Limit** (e.g., `$10.00` or your approved hackathon ceiling).
   - Unlike AWS Budgets (which sends email notifications only), the AWS **Spend Limit** pauses project usage if exceeded. *(Note: only the project owner can set or adjust this limit.)*
3. Navigate to **Billing and Cost Management -> Preferences -> Billing preferences -> Alert preferences** and enable **Receive AWS Free Tier alerts** + **CloudWatch billing alerts** (note billing metrics reside in `us-east-1`).
4. Navigate to **Billing and Cost Management -> Cost Explorer** -> click **Launch Cost Explorer** (enable if not active; takes ~24h to populate).
5. Navigate to **Billing and Cost Management -> Budgets -> Create a budget** *(proactive alerts complementing the AWS Spend Limit)*:
   - Select **Customize (advanced)** -> **Cost budget**.
   - **Budget name:** `SecretSanta-AccountC-Party-Monthly`.
   - **Period:** Monthly | **Renewal type:** Recurring | **Amount:** `$10.00`.
   - Add Alert 1: **Actual** >= `50%` (`$5.00`) -> Email `<PRASANNA_ALERT_EMAIL>`.
   - Add Alert 2: **Actual** >= `80%` (`$8.00`) -> Email `<PRASANNA_ALERT_EMAIL>`.
   - Add Alert 3: **Actual** >= `100%` (`$10.00`) -> Email `<PRASANNA_ALERT_EMAIL>`.
   - Add Alert 4: **Forecasted** >= `100%` (`$10.00`) -> Email `<PRASANNA_ALERT_EMAIL>`.
6. Review and click **Create budget**.
