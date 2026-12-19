# Slides draft: Secret Santa: The Game

8 slides, about 3 minutes if presented without the live demo. Speaker notes under each.
Use the SVG diagram (`images/secret_santa_unity_game_aws.svg`) so it stays sharp.

---

## 1. Title
**Secret Santa: The Game.** A gift exchange for friends who live far apart.
Team: Agneay B Nair · Chetan Kumar G · Prasanna · C S Deeraj
Visual: game title screen.

## 2. The problem
- Secret Santa across cities is a group chat, a spreadsheet and a lot of "who did I get again?"
- Someone always peeks, someone drops out, and the reveal falls flat over text.
*Notes:* keep it relatable, 15 seconds.

## 3. Our answer
A multiplayer game for the whole exchange: join → wishlist → draw → **kickoff together** → gift ideas → live party.
Visual: 5 screenshots in a row (lobby, wishlist, envelope, gift ideas, party).

## 4. The kickoff moment
- Everyone finds out at the same time, wherever they are.
- Santa announces your match out loud ("Ho! Ho! Ho!… You drew… Prasanna!").
- Your giftee's wishlist appears, plus AI gift ideas that fit the budget.
Visual: envelope + voice waveform. *Notes:* this is the slide to play the voice clip on.

## 5. Fair and private by design
- One gift chain; no self-matches or off-limits pairs.
- Dropouts re-link only the broken part of the chain.
- You can read only your own match. Your Santa sees your wishlist; you never learn who they are.

## 6. Built on AWS
- 4 AWS accounts, 3 regions, linked only by IAM-signed calls. No shared keys.
- Cognito + AppSync + DynamoDB · EventBridge Scheduler + Step Functions · Polly + S3 ·
  API Gateway WebSockets · CloudFront + WAF · Bedrock (Gemini fallback) · all in CDK.
Visual: architecture diagram (full slide).

## 7. What we learned
- Cross-account IAM is powerful but exact: a function URL needs both invoke permissions.
- New accounts have limits (Bedrock access, Lambda concurrency), so design fallbacks in from day one.
- Small polish (a voice, a pause before the name) makes the biggest difference to how it feels.

## 8. What's next
- **Public groups** (Chetan's idea): join an open exchange with strangers who share your interests,
  matched by budget and region.
- Mobile push on reveal night (already built on a branch).
- Bedrock for gift ideas once access is granted, with personalised voice styles.
- Wishlist deadline reminders and gift-shipped tracking.
Closing line: "Happy holidays! 🎅"
