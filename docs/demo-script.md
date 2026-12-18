# Secret Santa: The Game: demo script (about 4 minutes)

**Cast** (change the names if you swap roles):
- **Narrator (N):** talks the whole time and clicks nothing. Suggested: Deeraj.
- **Organiser (O):** shares their screen, creates the group, runs the draw and sets the reveal time. Suggested: Agneay.
- **Players P1 and P2:** join on their own laptops and show their screens when asked. Suggested: Chetan and Prasanna.

**Two endings:** **A** if Prasanna's party is live by 9 PM, **B** (ending at the reveal and the voice line) if not.

---

## Before you start (10 minutes ahead)

- [ ] Everyone has the CloudFront build open in Chrome, is signed in, has notifications off and their **sound on**.
- [ ] O starts with a fresh, empty group. Make sure no leftover DRAWN group in the sandbox has a reveal time set, or it will reveal by itself.
- [ ] Wishlists are pre-typed in a notepad so pasting is quick: P1 "books, filter coffee", P2 "headphones, board games".
- [ ] N has a tab open with the architecture diagram (`images/secret_santa_unity_game_aws.png`).
- [ ] Optional: a tab with the Step Functions execution list (project A) to show during the wait.
- [ ] The backup video is ready, in case the live demo fails.
- [ ] Rehearsal tip: each new wishlist costs one AI call for gift ideas. Re-using the same wishlist is free, because it's cached.

---

## The script

| Time | Who clicks | What's on screen | What N says |
|---|---|---|---|
| 0:00 | Nobody | Title / sign-in screen | "Secret Santa is fun, until your friends live in four different cities. *Secret Santa: The Game* turns the gift exchange into a multiplayer game, built on four AWS accounts." |
| 0:20 | **O** | Lobby → **Create group** (name, budget ₹1000) → shows the join code | "The organiser creates a group with a budget and shares a code." |
| 0:40 | **P1, P2** | They type the code, and their avatars pop into O's lobby | "Friends join from anywhere, and everyone's lobby updates live through AppSync." |
| 1:00 | **P1** | Adds a wishlist → taps **Gift ideas** → ideas appear with prices under budget | "Wishlists are private: only you can read yours. Stuck on what to buy? AI suggests gifts that fit the budget." |
| 1:30 | **O** | Sets an off-limits pair (optional) → **Run draw** | "The draw makes one gift chain. Nobody draws themselves or an off-limits pair, and the full pairing list never leaves the server." |
| 1:50 | **O** | Sets the reveal time **1 minute ahead** | "Now the magic part. The organiser just picks a reveal time. Nobody presses anything else." |
| 2:00 | Nobody | **The wait** (see the filler lines below) | About 60 seconds of talk |
| 3:00 | Nobody | Everyone's screen flips to the reveal by itself → **P1 unwraps → Santa's voice: "Ho! Ho! Ho!… You drew… Prasanna!"** | Stay quiet while the voice plays. Then: "Everyone hears only their own reveal, at the same moment, wherever they are." |
| 3:20 | **P1, P2** (A) | **Ending A:** Join the party → unwrap minigame → leaderboard | "Then everyone jumps into a live party in another AWS account and region, plays the minigame, and the scores land on the leaderboard." |
| 3:20 | **P2** (B) | **Ending B:** P2 shows their own reveal and voice line | "Every friend gets their own moment and their own voice line." |
| 3:45 | **N** | Architecture diagram | "Under the hood: four AWS accounts in three regions, talking only through IAM-signed calls, with no shared keys and everything in code. Secret Santa: The Game. Happy holidays!" |

### The wait (about 1 minute, while the reveal time arrives)

Use as many lines as you need, and stop as soon as the screens flip.

1. **(Optional: O switches to the Step Functions tab.)** "Right now, EventBridge Scheduler is checking every minute for groups whose reveal time has arrived. When ours comes up, it starts a Step Functions workflow."
2. "The workflow first pre-records every player's Santa voice line with Amazon Polly, in parallel, so the reveal plays instantly."
3. "Then it opens the party room in a different AWS account and region, and gives each player a private ticket."
4. "It can never reveal twice: every run has a unique name made from the group and the reveal time."
5. "And the gift ideas you saw? We built them for Amazon Bedrock. While Bedrock access is pending on our new account, they automatically fall back to Gemini. If Gemini is busy too, they fall back to a curated list, so the player never sees an error."
6. *(If you're still waiting:)* "Any second now. Santa's never late."

**If nothing happens 2 minutes after the reveal time:** O quietly runs the manual start from the runbook (`demo-runbook.md`) ("Start a reveal by hand") while N keeps talking. It's safe even if the automatic reveal starts at the same moment.

---

## Tips

- Rehearse once end to end with a timer. If it runs over, cut the off-limits pair and filler line 5 first.
- Only the reveal is time-sensitive. Anything else can be clicked again if it stutters.
- Keep cursors still while the voice line plays.

## Gemini limits (checked 18 December)

Gift ideas use Gemini 3.5 Flash Lite on the free tier while Bedrock is blocked.

| Limit | Free tier | Our peak so far |
|---|---|---|
| Requests per minute | 15 | 1 |
| Input tokens per minute | ~250K | almost 0 (about 300 per request) |

- Each **new** wishlist and budget costs 1 call. Repeats are cached for a day.
- Limits are per Google project. The daily quota resets at midnight Pacific (1:30 PM in India).
- If a limit is hit, players get curated ideas, never an error. During rehearsals, watch for
  `ideas_gemini_error` in the AI Lambda's logs (project D, ap-southeast-2).
