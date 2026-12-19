# Slides draft: Secret Santa: The Game

7 slides, about 3½ minutes without the live demo. Speaker notes under each.
Use the SVG diagram (`images/secret_santa_unity_game_aws.svg`) so it stays sharp.

---

## 1. Title
**Secret Santa: The Game.** A gift exchange for friends who live far apart.
Team: Agneay B Nair · Chetan Kumar G · Prasanna · C S Deeraj
Visual: game title screen.

## 2. The problem
- Secret Santa across cities is a group chat, a spreadsheet and a lot of "who did I get again?"
- Someone peeks, someone drops out, and the big reveal falls flat over text.
*Notes:* keep it relatable, about 15 seconds.

## 3. How it works
1. **Join:** the organiser creates a group with a budget; friends join with its ID.
2. **Wishlist:** everyone writes a short, private wishlist.
3. **Draw:** one gift chain, sealed. Nobody knows their match yet.
4. **Kickoff:** at the set time everyone finds out together, and Santa announces your match out loud.
5. **Gift ideas:** you see your giftee's wishlist and get AI gift ideas for them, within budget.
6. **Live party:** everyone races in the unwrapping minigame; the winner tops the leaderboard.
Visual: a row of screenshots (lobby, wishlist, envelope, gift ideas, party).
*Notes:* play the voice clip here: "Ho! Ho! Ho!… You drew… Prasanna!"

## 4. Race for hints
The kickoff doesn't hand you the whole wishlist. You race for it.

| You… | You see |
|---|---|
| open your envelope | **1 wish**, so nobody buys blind |
| play a round of the unwrapping race | **1 more wish** |
| win a round (Fastest Unwrapper) | **all of them** |

- Gift ideas use only the wishes you've unlocked, so racing makes the ideas better too.
- Every wishlist has at least 3 different wishes, so every level unlocks something new.
- Your giftee still never learns who their Santa is.
Visual: the Reveal screen with locked wishes, then the same screen after a win with every wish open.
*Notes:* "It turns the reveal into a reason to play: the faster you unwrap, the better you know
what to buy."

## 5. Architecture
- 4 AWS accounts in 3 regions: host (us-east-1), game delivery (us-east-1), party (ap-south-1),
  AI (ap-southeast-2).
- Cognito + AppSync + DynamoDB · EventBridge Scheduler + Step Functions · Polly + S3 ·
  API Gateway WebSockets · CloudFront + WAF · Bedrock with a Gemini fallback · all in CDK.
Visual: architecture diagram (full slide).
*Notes:* "The kickoff starts itself: a scheduler starts a workflow that records every voice line in
parallel, opens the party in another account and hands out private tickets."

## 6. Security and privacy
- **Private by design:** you can read only your own match. Your Santa sees your wishlist after the
  kickoff, and you never learn who they are. The full pairing table never leaves the server.
- **No shared keys:** accounts talk only through IAM-signed calls (SigV4); secrets live in
  Secrets Manager.
- **Least privilege:** every Lambda can do only its own job; the AI API never sees names.
- **No personal data we don't need:** no addresses or phone numbers; the game reminds players to
  keep personal details out of wishlists.
- **Protected delivery:** CloudFront with WAF; one-time, short-lived party tickets.

## 7. What's next
- **Public groups:** join an open Secret Santa with people you don't know yet, matched by
  **budget and country**. No addresses are ever shared; gifts go through in-game wishlists and
  gift ideas.
- Mobile push on kickoff night (already built on a branch).
- Bedrock for gift ideas once access is granted.
Closing line: "Happy holidays! 🎅"
