# Timeline

The plan assumes about three weeks. Stretch or squeeze the phases to fit the real deadline:

- Hackathon deadline: `__________`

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
