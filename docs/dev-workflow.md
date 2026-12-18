# Development workflow

## Branches

- `main` is always deployable. Nobody pushes to it directly.
- Branch names: `<area>/<short-description>`, for example `backend/draw-lambda`,
  `unity/lobby-screen`, `party/realtime-script`, `ai/voice-api`.
- Open a pull request early (draft is fine). Merge after one review.
  A change to `docs/integration-contracts.md` needs approval from everyone it affects.

## Commits

Use short, imperative messages with the area first:

```
backend: add Draw Lambda with off-limits check
unity: wire lobby to onGroupUpdated subscription
```

## Sandboxes

- Everyone deploys a personal copy of their own slice into their own AWS account while building.
- Integration happens in account A (and C and D for the cross-account services), deployed from `main`.
- Resources are created only from code in this repo, never by clicking in the console.

## Secrets

- No AWS access keys, tokens, `.env` files or Unity service keys in Git.
- Use IAM roles. Keep local credentials in your AWS CLI profile.
- Config values that aren't secret (Region, endpoint URLs) go in `config/*.example` files,
  and each person keeps a local copy that Git ignores.

## Unity specifics

- The team uses Unity 6.7 LTS (recorded in `unity/README.md`). Everyone installs the same patch release.
- Set up Git LFS for large binary assets (`*.psd`, `*.fbx`, `*.wav`, `*.png` over 1 MB)
  before the first asset commit.
- Use the Force Text serialization mode and visible meta files, so scenes and prefabs merge cleanly.

## Issues

- Label each issue with its area: `backend`, `unity`, `party`, `ai`, `docs`.
- Assign each issue to exactly one owner.
