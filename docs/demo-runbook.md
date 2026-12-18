# Demo runbook (project A sandbox)

The demo runs on project A's **sandbox** stage in us-east-1 (see [Timeline](timeline.md)). Run
every command from `backend/`, signed in to project A. Outputs land in `backend/cdk-outputs.json`,
which is never committed.

## Deploy

Pass **every** flag on **every** deploy. A flag left out is removed from the stack: without
`alarmEmail` the alarm emails stop, without `partyBaseUrl` reveals go back to the mocked party, and
without `leaderboardUrl` the leaderboard goes back to mock scores.

```powershell
npx cdk diff
npx cdk deploy --all --outputs-file cdk-outputs.json `
  -c aiBaseUrl=https://724gyf7auta5vjgqsar5g35k5a0mlqpm.lambda-url.ap-southeast-2.on.aws `
  -c aiAccountId=069632764542 `
  -c alarmEmail=<your email> `
  -c partyBaseUrl=<Prasanna's CreatePartyUrl> `
  -c leaderboardUrl=<Prasanna's LeaderboardUrl> `
  -c partyAccountId=670163018229
```

Leave out `partyBaseUrl` and `leaderboardUrl` until Prasanna's Party API is deployed and allows
`RevealWorkerRoleArn` (on `POST /party`) and `LeaderboardRoleArn` (on `GET /leaderboard`). Keep
`partyAccountId` whenever either is set. The outputs `RevealPartyMode` and `LeaderboardMode` say
`live` or `mock`, and `RevealTickState` says whether automatic reveals are on.

To pause automatic reveals (for example while testing reveals by hand), add `-c revealTick=false`.
Deploy again without it to turn them back on.

## The reveal (automatic)

The reveal starts by itself. Every minute, the reveal tick starts the reveal workflow for each
`DRAWN` group whose `revealAt` has arrived.

**On stage:** after the draw, the organiser sets the reveal time **1 to 2 minutes ahead** in the
game (`setRevealAt`). The reveal starts within about a minute of that time and takes about
5 seconds; every member's game switches to the reveal through `onGroupUpdated`. In the live test,
a reveal time 20 seconds ahead revealed 35 seconds after it was set.

- It never reveals a group twice. Each run is named `<groupId>-<revealAt>`, and a `REVEALED`
  group is skipped. Changing the reveal time before it arrives simply moves the reveal.
- **Any** `DRAWN` group whose reveal time passed in the last 2 days reveals at the next tick,
  test groups included. Older ones are ignored.
- If a reveal fails, the group stays `DRAWN`, an alarm email arrives, and the next tick tries again.

## Start a reveal by hand (fallback)

Use this if the reveal hasn't started 2 minutes after the reveal time, or if automatic reveals are
paused. The group must be `DRAWN`. Get its ID from the organiser, or find the `DRAWN` group in the
sandbox's Groups table, then:

```powershell
$sm = (Get-Content cdk-outputs.json | ConvertFrom-Json).'SecretSanta-sandbox-Reveal'.RevealStateMachineArn
aws stepfunctions start-execution --region us-east-1 --state-machine-arn $sm `
  --name "demo-$(Get-Date -Format HHmmss)" --input '{"groupId":"<group ID>"}'
```

It takes about 5 seconds. Starting it again on a `REVEALED` group does nothing, so it's safe even
if the automatic reveal starts at the same time.

## Before the demo

1. **Rehearse** with 4 real people on the CloudFront build: sign up, create and join a group,
   pick avatars, wishlists, gift ideas, draw, set the reveal time, reveal and voice line, party,
   leaderboard.
2. **Clean the sandbox:** delete the test groups from rehearsals so the demo starts empty. Ask
   before deleting anything a teammate is still using. Before cleaning, make sure no leftover
   `DRAWN` group has a reveal time set, or it will reveal by itself.
3. **WAF on** for Chetan's CloudFront distribution (`-c enableWaf=true` in `unity/infra`).
4. **Backup video** of the whole flow, in case the live demo fails.

## What each piece depends on

| Step in the demo | Needs |
| --- | --- |
| Sign-up, groups, wishlists, draw, avatars | Project A only (avatars: once #36 is deployed) |
| Gift ideas, voice line | Project D (Gemini fallback while Bedrock is blocked) |
| Reveal at the set time | Project A's reveal tick and workflow; project D for voice warm-up |
| Party, live results | Project C's Party API and WebSocket API, in ap-south-1 |
| Leaderboard | Project A's `leaderboard` query; real scores need project C's `GET /leaderboard` (mock until then) |
