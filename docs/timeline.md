# Timeline

The plan assumes about three weeks. Stretch or squeeze the phases to fit the real deadline:

- Hackathon deadline: **20 December 2026, 11:59 PM** (end of the day). Keep the evening of the 20th for submitting, not building.

## Final two days (decided 18 December)

We demo on **project A's sandbox stage**, which is already wired to every project and tested end
to end. A separate `demo` stage would mean new role ARNs for Deeraj and Prasanna to allow, a new
Unity config and a full re-test, which two days can't absorb. Nobody runs `cdk destroy` on the
sandbox until after judging. The steps are in the [demo runbook](demo-runbook.md).

| Day | Agneay | Chetan | Prasanna | Deeraj |
| --- | --- | --- | --- | --- |
| **18th** | Alarm emails on; redeploy with the real Party API as soon as it's up; live test | Reveal.unity and voice playback on family2k20; Party.unity once the party is live | **Deploy the party to ap-south-1** and allow `RevealWorkerRoleArn` (the critical path) | Open the CORS PR; `revealAt` schedule only if it's quick |
| **19th** | Fixes; **4-person rehearsal** in the afternoon; backup video in the evening | Fixes; WAF on in the evening | Fixes; watch the party alarms during the rehearsal | Fixes; demo script |
| **20th** | Code freeze (fixes only); clean the sandbox data; submit | | | |

**Cut for the deadline:** push notifications, the Android build, Addressables. The cumulative
leaderboard (`leaderboard(groupId)`) ships only if the live party is up on the 18th; the live
round results on the party WebSocket already give the demo a leaderboard. Reveals are started by
hand (see the runbook) unless the `revealAt` schedule lands in time.

| Phase | Agneay — core backend | Chetan — Unity client | Prasanna — live party | Deeraj — AI, reveal night | Gate at the end |
| --- | --- | --- | --- | --- | --- |
| Days 1–2: setup | Repo, IAM roles, schema frozen | Unity project, sign-in screen | WebSocket API: connect with a token, echo | Bedrock and Polly access, AI mocks | **Contracts frozen** |
| Week 1: mocked path | AppSync, tables, Draw Lambda | Lobby and wishlist over GraphQL | Party API returns a real session | Ideas and voice APIs, reveal workflow | **End to end on mocks** |
| Week 2: real features | Dropout repair, telemetry | Reveal and party scenes, WebGL build | Unwrap minigame, leaderboard | Schedules, push, gift ideas in the game | **Feature freeze** |
| Week 3: polish and demo | Final deploy to account A, load test | Art, sound, CloudFront and WAF | Throttling, 12-player load test, demo session | Voice clips, demo script | **Demo** |

## The gate that matters most

**End to end on mocks**, at the end of week 1. A player can sign in, run a draw, get a party
session and hear a voice line, even if every piece behind it is still a stub. After that, the
rest of the work is filling in real logic behind contracts that already work.

## Rhythm

- 15-minute standup every two days: what I shipped, what I'm on, what's blocking me.
- A weekly integration session: merge to `main`, deploy, play the build together.
