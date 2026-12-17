# Risks and fallbacks

| Risk | Owner | Fallback |
| --- | --- | --- |
| GameLift is blocked on a free-plan account, or Realtime takes too long to learn | Prasanna | Run the unwrap party as a turn-based game over AppSync subscriptions, with no game servers. Or upgrade account C to a paid plan within 6 months, which keeps its credits |
| A cross-account call fails late | Agneay | Wire the whole path with mocks by the end of week 1, so every hop is proven early |
| iOS push needs a paid Apple developer membership | Deeraj, Chetan | Use Android push through Firebase plus in-game alerts over AppSync. WebGL gets in-game alerts only |
| One account runs out of credit | That account's owner | Redeploy that slice into another account from this repo. That's why everything lives in code |
| Free-tier credits expire | Everyone | Credits end 6 months after sign-up, so record each account's expiry date |
| The draw has no valid answer (too many off-limits pairs) | Agneay | Detect it before drawing and show the organiser which rule to relax |
| A Bedrock model isn't available in the chosen Region | Deeraj | Pick the Region on day 1 with this in mind, or fall back to a curated ideas list |
