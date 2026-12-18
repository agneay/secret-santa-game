# backend/reveal/ — reveal-night workflow (deployed to account A)

**Owner:** Deeraj · **Deployed by:** Agneay's CDK app (`backend/`), project A, us-east-1

The Step Functions workflow that turns a `DRAWN` group into a live reveal: it warms each
player's Santa voice clip, opens the party and hands every player their ticket through the
IAM-only `openParty` mutation. **Scheduled:** it starts by itself when a group's `revealAt` arrives.
Push notifications come next; the party can be mocked.

```
{"groupId":"g-123"}
   │
LoadGroup ── group REVEALED? ──yes──▶ NothingToDo
   │ DRAWN, every member has an assignment
WarmVoices   Map, ≤5 at a time: POST /voice per player (account D). Best effort
   │
OpenParty    POST /party (project C, or a mock) → openParty mutation → group REVEALED
   │
PartyOpen
```

| Step | Lambda | Notes |
| --- | --- | --- |
| LoadGroup | `lambda/load-group.ts` | Returns **player IDs only**, so who drew whom never enters the execution history. Fails `NotDrawn`, `GroupNotFound` or `AssignmentsIncomplete` |
| WarmVoices | `lambda/warm-voice.ts` | Same text as `myVoiceLine` (`voiceLineText`), so the S3 cache key matches. A failure here doesn't stop the reveal: the clip is made on first open instead |
| OpenParty | `lambda/open-party.ts` | Party call and `openParty` in one Lambda, so **join tokens never enter the execution history**, and a retry always uses fresh tokens. Selects **every `Group` field** so `onGroupUpdated` subscribers get full data |

**Failures:** retries on throttling, 5xx and bad party responses. Anything else ends in
`RevealFailed` and raises the `RevealFailedAlarm`. `openParty` is one transaction, so the group
stays `DRAWN` and you can simply start the workflow again. A re-run on a `REVEALED` group does nothing.

**Privacy:** Lambdas log counts and error types only. The state machine logs errors without
execution data.

## Scheduled reveals (the tick)

EventBridge Scheduler runs `lambda/reveal-tick.ts` **every minute**. It scans Groups for `DRAWN`
groups whose `revealAt` has arrived and starts the workflow for each one, so a reveal starts
within about a minute of `revealAt`. No change to the Groups table or `setRevealAt` is needed.

- **Never twice:** each run is named `<groupId>-<revealAt in epoch seconds>`. Step Functions
  refuses a second run with the same name, so overlapping or repeated ticks can't double-reveal.
- **Rescheduling works:** a new `revealAt` gives a new name, so the group still reveals at the new time.
- **Too late is skipped:** reveals more than 2 days overdue are ignored (for example a test group
  left `DRAWN`). Start those by hand.
- **After a failed run** (`RevealFailedAlarm`), the tick won't retry the same `revealAt`. Fix the
  cause, then start the workflow by hand or set a new `revealAt`.
- **Heads-up for the sandbox:** once deployed, any `DRAWN` group whose `revealAt` passed in the last
  2 days is revealed at the next tick. Deploy with `-c revealTick=false` to keep the schedule off.
- The tick reads only `id`, `status` and `revealAt`, logs counts only, and can do nothing but
  scan Groups and start this one workflow. `RevealTickErrorsAlarm` fires if it keeps failing.

## Plugging it into the CDK app (Agneay)

1. In `lib/api-stack.ts`, expose the API (and optionally the alarm topic):
   ```ts
   public readonly api: GraphqlApi;          // set: this.api = api;
   public readonly alarmTopic?: Topic;       // if you already create one
   ```
2. In `bin/app.ts`:
   ```ts
   import { RevealStack } from '../reveal/lib/reveal-stack';

   const api = new ApiStack(app, `${prefix}-Api`, { ... });
   new RevealStack(app, `${prefix}-Reveal`, {
     env,
     config,
     tables: data.tables,
     graphqlUrl: api.api.graphqlUrl,
     graphqlApiArn: api.api.arn,
     alarmTopic: api.alarmTopic,
     description: 'Secret Santa: reveal-night workflow (Deeraj)',
   });
   ```
3. `npx cdk deploy SecretSanta-sandbox-Reveal`. The stack tags itself `owner=deeraj`.

## Context values

Reuses `aiBaseUrl` and `aiAccountId` from the backend config. Adds:

| Key | Meaning |
| --- | --- |
| `partyBaseUrl` | Prasanna's Party API function URL. Empty: a mocked `POST /party` (contract shape, `wss://` endpoint), **sandbox only**: synth fails in the `demo` stage without it, so real groups never reveal into a mock party |
| `revealTick` | `false` creates the every-minute schedule disabled. Default: enabled |
| `partyAccountId` | Project C's 12-digit ID; required with `partyBaseUrl`. The Region to sign for (ap-south-1) is read from the URL |

## After the first deploy

The `RevealWorkerRoleArn` output is the one role all three Lambdas use. Send it to:
- **Prasanna**, to allow on `POST /party`
- **Deeraj**, to allow on `POST /voice` (`-c callerRoleArns=...` in `ai/`)

## Run it by hand

```powershell
aws stepfunctions start-execution --state-machine-arn <RevealStateMachineArn> --input '{\"groupId\":\"g-123\"}'
```
The group must be `DRAWN`. Watch it in the Step Functions console; then `myPartyTicket` returns
a ticket for every member and `onGroupUpdated` fires with `status: REVEALED`.

## Checks

Run from `backend/`:
```powershell
npx tsc --noEmit -p reveal/tsconfig.json
npm test                                              # includes reveal/test
npx cdk synth --strict --app "npx tsx reveal/app.ts"  # stand-alone synth with placeholder tables
```

## Next versions

- A wishlist nudge before the draw (the schema has no wishlist deadline yet; it'll come with push)
- SNS mobile push through Firebase (server key in Secrets Manager), with in-game alerts as the fallback
