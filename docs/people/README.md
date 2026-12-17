# Per-person briefs and Claude prompts

Each teammate has one file here: what they own, their tasks by phase, what they hand over,
and prompts to paste into Claude (Claude Code works best, run from the repo root).

| Person | Brief |
| --- | --- |
| Agneay B Nair: core backend, integration lead | [agneay-backend.md](agneay-backend.md) |
| Chetan Kumar G: Unity client and delivery | [chetan-unity.md](chetan-unity.md) |
| Prasanna: live reveal party (serverless WebSockets) | [prasanna-party.md](prasanna-party.md) |
| Deeraj: AI touches and reveal night | [deeraj-ai-reveal.md](deeraj-ai-reveal.md) |

## How to use the prompts

1. Clone the repo and open Claude in the repo root, so it can read `docs/`.
2. Paste **Prompt 0 (kickoff)** first. It gives Claude the whole context and your role.
3. Then use the phase prompts in order. Each one ends with a "done when" check.
4. Fill in the `<…>` placeholders: Region, Unity version, endpoint URLs and account IDs.
   Never paste access keys, passwords or tokens into a prompt.

## Rules every prompt repeats

- Work only in your own folder, plus the shared docs through a pull request.
- Build against the frozen contracts in `docs/integration-contracts.md`. Mock the other slices until they're real.
- Create AWS resources only from code in this repo. Tag them `project=secret-santa` and `owner=<name>`.
- Never commit secrets.
- Keep costs low. You have $100 of credit, and it can't be moved to another account.
