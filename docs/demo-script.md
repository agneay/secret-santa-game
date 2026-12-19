# Secret Santa: The Game: demo script (about 4½ minutes)

**Cast** (change the names if you swap roles):
- **Narrator (N):** talks the whole time and clicks nothing. Suggested: Deeraj.
- **Organiser (O):** shares their screen, creates the group, draws names and sets the kickoff. Suggested: Agneay.
- **Players P1 and P2:** join from their own laptops and share their screens when asked. Suggested: Chetan and Prasanna.

**Ending A is the plan:** the live party is deployed. Ending B (stop after the reveal) is the
fallback if the party misbehaves on the day.

---

## Before you start (15 minutes ahead)

- [ ] **Demo accounts:** O, P1 and P2 each sign in to their own team demo account on the CloudFront
      build (already confirmed, no email code). Passwords stay out of docs and off screen: sign in
      *before* sharing your screen. Judges use Judge 1–3; their passwords are only in the submission form.
- [ ] Sound on for everyone, notifications off, browser zoom 100%.
- [ ] Wishlists ready to paste, **at least 3 different wishes each** (the race unlocks them; they
      can't be edited after the kickoff): O "scented candle, notebook, green tea, puzzle";
      P1 "books, filter coffee, fairy lights, warm socks"; P2 "headphones, board games, dark chocolate, plant".
- [ ] No leftover group with names drawn and a kickoff time set, or it starts by itself.
- [ ] N has the architecture diagram open (`docs/images/secret_santa_unity_game_aws.png`).
- [ ] Optional: the Step Functions execution list (project A) in a tab, to show during the wait.
- [ ] Backup video ready.

---

## The script

| Time | Who clicks | What's on screen | What N says |
|---|---|---|---|
| 0:00 | Nobody | Sign-in screen | "Secret Santa is fun, until your friends live in four different cities. *Secret Santa: The Game* turns the gift exchange into a multiplayer game, built on four AWS accounts." |
| 0:20 | **O** | **Create a group** (name, budget ₹1000) → shows the group ID | "The organiser creates a group with a budget and shares the ID." |
| 0:35 | **P1, P2** | **Join a group** → paste the ID → their names pop into O's lobby | "Friends join from anywhere, and every lobby updates live." |
| 0:50 | **P1** | Wishlist → paste 3+ wishes → **Save wishlist** | "Everyone writes a short wishlist of at least three wishes. Only your Secret Santa will ever see it, and only after the kickoff." |
| 1:10 | **O** | **Draw names** → "Names drawn and sealed" | "The draw makes one gift chain. Nobody draws themselves, and nobody knows who they're buying for yet, not even the organiser." |
| 1:25 | **O** | **Kick off in 1 minute** → "Kickoff at …" | "Now the organiser sets the kickoff. Everyone finds out together, at the same moment, wherever they are." |
| 1:30 | Nobody | **The wait** (filler lines below) | About 60 seconds |
| 2:30 | Nobody | Every screen switches to the kickoff by itself → P1 **opens the envelope** → **Santa: "Ho! Ho! Ho!… You drew… Prasanna!"** | Stay quiet while the voice plays. Then: "Each player hears only their own match." |
| 2:50 | **P1** | The envelope shows **1 wish** from Prasanna's list → **Get gift ideas for Prasanna** → 4–5 ideas, all under budget | "The envelope shows one of Prasanna's wishes, and Prasanna will never know who their Santa is. **Play the race to unlock one more wish; win to unlock all of them.** Stuck already? AI turns the wishlist into gift ideas that fit the budget." |
| 3:20 | **P1, P2** | **Join live party** → **Start round** → tap the present as fast as possible | "So everyone jumps into the unwrapping race: a live party in another AWS account and region, over WebSockets." |
| 3:50 | **P1** | Round over → "Fastest Unwrapper!" → everyone who played gets **one more wish**; the winner unlocks **all of them** → **Leaderboard** | "Everyone who played unlocks one more wish, and the winner unlocks the whole list, plus bragging rights until gift day. Every round lands on the group leaderboard." |
| 4:05 | **N** | Architecture diagram | "Under the hood: four AWS accounts in three regions, talking only through IAM-signed calls, with no shared keys and everything in code. Secret Santa: The Game. Happy holidays!" |

**Ending B (only if the party fails on the day):** at 3:20, P2 shows their own kickoff and voice
line instead, then go straight to the architecture diagram.

### The wait (about 1 minute, before the kickoff)

Use as many lines as you need, and stop as soon as the screens switch.

1. *(Optional: O switches to the Step Functions tab.)* "Right now EventBridge Scheduler checks every minute for groups whose kickoff time has arrived. When ours comes up, it starts a Step Functions workflow."
2. "The workflow first records every player's Santa voice line with Amazon Polly, in parallel, so it plays instantly."
3. "Then it opens a party room in another AWS account and region, and hands each player a private ticket."
4. "It can never kick off twice: every run has a unique name made from the group and the time."
5. "The gift ideas you're about to see were built for Amazon Bedrock. While Bedrock access is pending on our new account, they fall back to Gemini automatically, and if that's busy too, to a curated list. Players never see an error."
6. *(If you're still waiting:)* "Any second now. Santa's never late."

**If nothing happens 2 minutes after the kickoff time:** O runs "Start a reveal by hand" from
`demo-runbook.md` while N keeps talking. It's safe even if the automatic start fires at the same time.

---

## AI headroom (checked 19 December)

Gift ideas use Gemini 3.5 Flash Lite on the free tier while Bedrock is blocked.

| Limit | Free tier | Our peak so far |
|---|---|---|
| Requests per minute | 15 | 6, in a deliberate burst test |
| Input tokens per minute | ~250K | almost 0 (about 300 per request) |

- One **Get gift ideas** press with a new wishlist = 1 call. Repeats are cached for a day, so
  re-running the same demo group costs nothing.
- **Plan for the day:** rehearsal (~10 calls), video (~5), live demo (~3) and judges trying it
  (a few each) all fit easily under 15 per minute. Avoid 15+ people pressing it in the same minute.
- If a limit is hit or Gemini answers badly, players get curated in-budget ideas instead.
  At least 4 ideas are always shown.
- Voice lines handle any name: tested with D'Souza, José Núñez, Anne-Marie O’Neil and names
  containing `&` or `<`.
- Daily quota resets at midnight Pacific (1:30 PM in India).

---

## Tips

- Rehearse once with a timer. If it runs long, cut filler line 5 and the leaderboard first.
- Only the kickoff is time-sensitive. Anything else can be clicked again if it stutters.
- Keep cursors still while the voice line plays.
