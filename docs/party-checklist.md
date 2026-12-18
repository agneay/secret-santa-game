# Party deploy: what the reveal needs from Prasanna (project C)

> What the reveal workflow (`backend/reveal`) needs from the party in project C. Owner: Deeraj, with Prasanna.

The reveal workflow (project A, us-east-1) calls the party **once per reveal**:

```
POST <partyBaseUrl>/party          (Lambda function URL, auth AWS_IAM, SigV4 for service "lambda")
Content-Type: application/json
{ "groupId": "<id>", "playerIds": ["<userId>", ...] }
```

It must answer **200** within **15 seconds** with:

```json
{
  "gameSessionId": "pty-...",
  "endpoint": "wss://<api>.execute-api.ap-south-1.amazonaws.com/<stage>",
  "expiresAt": "2026-12-20T18:00:00Z",
  "playerSessionIds": { "<userId>": "<token>", "...": "..." }
}
```

Rules the reveal checks (it fails the reveal otherwise):
- `endpoint` is `wss://`, **no query string**, at most 512 characters.
- `playerSessionIds` has a token for **every** player ID sent.
- Calling it again for the same group must work: retries send the same body, and the newest tokens win.

## Checklist, in order

1. [ ] Prasanna deploys the party stack in ap-south-1 and gives the **function URL** and the **project C account ID**.
2. [ ] The function URL's resource policy allows the RevealWorker role from project A with **both** actions:
       `lambda:InvokeFunctionUrl` (condition `lambda:FunctionUrlAuthType = AWS_IAM`) **and** `lambda:InvokeFunction`.
       Agneay sends him the `RevealWorkerRoleArn` output privately. Same for `LeaderboardRoleArn` on `GET /leaderboard`.
3. [ ] Quick self-test by Prasanna: a signed POST with 2 fake player IDs returns the shape above. An **unsigned** call returns 403.
4. [ ] Agneay redeploys with `-c partyBaseUrl=<url without trailing slash> -c partyAccountId=<project C id>`.
       The output `RevealPartyMode` must say `live`.
5. [ ] End-to-end: a test group with a reveal time 1 minute ahead → reveal → Chetan's game connects to the `wss://` endpoint with its ticket.
6. [ ] Clean up the test group afterwards.

## If it fails

| Symptom | Likely cause |
|---|---|
| Reveal fails with `UpstreamError` 403 | Resource policy is missing one of the two actions, or has the wrong role ARN |
| `UpstreamError` 403 with a signature message | Signed for the wrong Region: the URL must be the ap-south-1 one |
| `InvalidPartyResponse` | Response shape: endpoint isn't wss://, has a query string, or a player has no token |
| `States.Timeout` | Party took longer than 15 s (cold start + GameLift?). Warm it up before the demo |
| `RevealPartyMode = mock` | `partyBaseUrl` was not passed on the last deploy |

If the party isn't live by **9 PM**, deploy without `partyBaseUrl` (mock party) and use **ending B** of the demo script.
