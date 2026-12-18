# Account C — CloudWatch Monitoring & Alarms (`party/lib/constructs/party-monitoring.ts`)

**Owner:** Prasanna (Account C, Region `ap-south-1`)  
**Status:** Synthesized via AWS CDK; **not yet deployed to live AWS**.

---

## 1. Design Goals & Budget Fit
- **Week 3 Objective:** Alert cleanly on operational failures, integration breaks, throttling, latency spikes, and failed round finalizations/broadcasts without noisy false positives.
- **Cost Discipline (`$10/mo` Budget):** AWS CloudWatch provides **10 alarm metrics/month Always Free**. By using CloudWatch `MathExpression` aggregation across homogeneous Lambda/DynamoDB/Step Functions signals plus 2 structured JSON log `MetricFilter`s, all 10 alarms stay **within the 10-alarm Always Free tier** (`$0.00/mo` estimated alarm charge).
- **Noise Suppression:** Every alarm sets `TreatMissingData: NotBreaching` (idle parties do not page) and duration alarms require `2` consecutive 1-minute breaches to filter cold-start spikes.

---

## 2. Complete Alarm Inventory (10 Alarms + 2 Log Metric Filters)

| # | Alarm Name | Namespace(s) | Metric(s) & Dimensions | Threshold & Eval | What It Detects |
| --- | --- | --- | --- | --- | --- |
| 1 | `SecretSanta-<stage>-Party-LambdaErrors` | `AWS/Lambda` | `SUM` of `Errors` (`FunctionName` across all 10 Party Lambdas) | `>= 1` in `1m` (`1/1`) | Any unhandled exception in authorizer, WS routes, finalizer, or Party API |
| 2 | `SecretSanta-<stage>-Party-LambdaThrottles` | `AWS/Lambda` | `SUM` of `Throttles` (`FunctionName` across all 10 Party Lambdas) | `>= 1` in `1m` (`1/1`) | Account concurrency exhaustion or burst throttling |
| 3 | `SecretSanta-<stage>-Party-FinalizeDurationHigh` | `AWS/Lambda` | `FinalizeFn` `Duration` `Maximum` (`FunctionName`) | `>= 10,000 ms` in `1m` (`2/2`) | Finalizer approaching its `15s` timeout (`66%`) |
| 4 | `SecretSanta-<stage>-Party-HotPathDurationHigh` | `AWS/Lambda` | `MAX` `Duration` of `TapFn`, `StartFn`, `CreatePartyFn` (`FunctionName`) | `>= 5,000 ms` in `1m` (`2/2`) | Latency degradation on real-time tap/start/API (`50%` of `10s` timeout) |
| 5 | `SecretSanta-<stage>-Party-WebSocketIntegrationErrors` | `AWS/ApiGateway` | `IntegrationError` `Sum` (`ApiId`, `Stage=prod`) | `>= 1` in `1m` (`1/1`) | API Gateway <-> Lambda WebSocket route or authorizer integration failure |
| 6 | `SecretSanta-<stage>-Party-WebSocketExecutionErrors` | `AWS/ApiGateway` | `ExecutionError` `Sum` (`ApiId`, `Stage=prod`) | `>= 1` in `1m` (`1/1`) | API Gateway WebSocket runtime/routing execution failure |
| 7 | `SecretSanta-<stage>-Party-DynamoDbThrottles` | `AWS/DynamoDB` | `SUM` of `ThrottledRequests`, `ReadThrottleEvents`, `WriteThrottleEvents` (`TableName` on `PartyState` + `Leaderboard`) | `>= 1` in `1m` (`1/1`) | Hot-partition or on-demand DynamoDB throttling |
| 8 | `SecretSanta-<stage>-Party-RoundTimerFailures` | `AWS/States` | `SUM` of `ExecutionsFailed` + `ExecutionsTimedOut` (`StateMachineArn` of `RoundTimer`) | `>= 1` in `1m` (`1/1`) | Step Functions round timer exhausted retries or hit 15m timeout |
| 9 | `SecretSanta-<stage>-Party-FailedRoundFinalization` | `SecretSanta/Party` *(MetricFilter)* | `FailedRoundFinalization` on `RoundTimerFinalizeFnLogs` (`{ $.event = "party_finalize_failed_recorded" }`) | `>= 1` in `1m` (`1/1`) | Finalizer entered `RecordFinalizeFailure` & emitted `FINALIZATION_RETRYABLE` |
| 10 | `SecretSanta-<stage>-Party-ResultsBroadcastIncomplete` | `SecretSanta/Party` *(MetricFilter)* | `ResultsBroadcastIncomplete` on `RoundTimerFinalizeFnLogs` (`{ $.event = "ws_results_broadcast_incomplete" }`) | `>= 1` in `1m` (`1/1`) | Partial `@connections` delivery failure triggering results broadcast retry |
