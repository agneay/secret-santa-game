# Demo runbook (project A sandbox)

The demo runs on project A's **sandbox** stage in us-east-1 (see [Timeline](timeline.md)). Run
every command from `backend/`, signed in to project A. Outputs land in `backend/cdk-outputs.json`,
which is never committed.

## Deploy

Pass **every** flag on **every** deploy. A flag left out is removed from the stack: without
`alarmEmail` the alarm emails stop, and without `partyBaseUrl` reveals go back to the mocked party.

```powershell
npx cdk diff
npx cdk deploy --all --outputs-file cdk-outputs.json `
  -c aiBaseUrl=https://724gyf7auta5vjgqsar5g35k5a0mlqpm.lambda-url.ap-southeast-2.on.aws `
  -c aiAccountId=069632764542 `
  -c alarmEmail=<your email> `
  -c partyBaseUrl=<Prasanna's CreatePartyUrl> `
  -c partyAccountId=670163018229
```

Leave out the two `party` flags until Prasanna's Party API is deployed and allows
`RevealWorkerRoleArn`. The `RevealPartyMode` output says `live` or `mock`.

## Start a reveal by hand

The group must be `DRAWN`. Get its ID from the organiser, or find the `DRAWN` group in the
sandbox's Groups table, then:

```powershell
$sm = (Get-Content cdk-outputs.json | ConvertFrom-Json).'SecretSanta-sandbox-Reveal'.RevealStateMachineArn
aws stepfunctions start-execution --region us-east-1 --state-machine-arn $sm `
  --name "demo-$(Get-Date -Format HHmmss)" --input '{"groupId":"<group ID>"}'
```

It takes about 5 seconds. Every member's game switches to the reveal through `onGroupUpdated`.
Starting it again on a `REVEALED` group does nothing. If it fails, the group stays `DRAWN`, an
alarm email arrives, and you can start it again once the cause is fixed.

## Before the demo

1. **Rehearse** with 4 real people on the CloudFront build: sign up, create and join a group,
   wishlists, gift ideas, draw, reveal, party.
2. **Clean the sandbox:** delete the test groups from rehearsals so the demo starts empty. Ask
   before deleting anything a teammate is still using.
3. **WAF on** for Chetan's CloudFront distribution (`-c enableWaf=true` in `unity/infra`).
4. **Backup video** of the whole flow, in case the live demo fails.

## What each piece depends on

| Step in the demo | Needs |
| --- | --- |
| Sign-up, groups, wishlists, draw | Project A only |
| Gift ideas, voice line | Project D (Gemini fallback while Bedrock is blocked) |
| Reveal | Project A's reveal workflow; project D for voice warm-up |
| Party, live results | Project C's Party API and WebSocket API, in ap-south-1 |
