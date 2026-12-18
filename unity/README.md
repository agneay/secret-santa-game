# unity/ — game client (account B for hosting)

**Owner:** Chetan Kumar G · **Realtime module:** paired with Prasanna

The Unity project: sign-in, lobby, wishlist, draw and reveal screens, the GraphQL client
with subscriptions, Addressables, and the WebGL build hosted on S3 and CloudFront.

- Unity Editor version: **Unity 6.7 LTS** (agreed by the team). Everyone uses the same 6.7 LTS patch release; `ProjectSettings/ProjectVersion.txt` records the exact one.
- Targets: Android, WebGL (iOS only if someone has an Apple developer account)
- Git LFS rules are in `unity/.gitattributes`. Run `git lfs install` once before the first asset commit.

## Open the project

1. Unity Hub → **Add** → **Add project from disk** → pick this `unity/` folder.
2. On first open, the editor applies the project settings (Force Text, visible meta files,
   Brotli WebGL) and creates the two config assets.
3. Menu **Secret Santa → Rebuild All Scenes** (SignIn is build index 0, Lobby is 1), then press **Play**
   in the SignIn scene.

On mocks: sign up with any email, confirm with `123456`, and you land in the lobby. Create a group and
three mock players join it two seconds apart, so you can watch live updates on one machine. You can
also join the ready-made group `g-demo`.

## Config (no secrets in Git)

| Asset | In Git? | Purpose |
| --- | --- | --- |
| `Assets/_Project/Config/Resources/AwsConfig.asset` | Yes | Empty values, so a fresh clone runs on mocks |
| `Assets/_Project/Config/Local/Resources/AwsConfigLocal.asset` | **No** (gitignored) | Your real Region, Cognito and AppSync IDs |

Menu **Secret Santa → Select Local AWS Config** opens the local one. If the Region or the app client
ID is empty, or **Use Mock Backend** is ticked, the game runs on mocks (sign-up code: `123456`).

Cognito needs an app client with **no client secret** and **ALLOW_USER_PASSWORD_AUTH** enabled.

The lobby uses AppSync only when Cognito is real **and** `appSyncGraphqlUrl` is filled in. Leave
`appSyncRealtimeUrl` empty: it's derived from the GraphQL URL (`appsync-api` → `appsync-realtime-api`).
Set it only if AppSync sits behind a custom domain.

## Networking (works on WebGL and Android)

| Piece | How |
| --- | --- |
| Queries and mutations | `Net/GraphQL/GraphQLClient`: HTTPS POST through `UnityWebRequest`, `Authorization: <Cognito ID token>`. Refreshes the token when it's within 5 minutes of expiry, and retries once on 401. |
| Subscriptions | `Net/GraphQL/AppSyncRealtimeClient`: the [AppSync real-time WebSocket protocol](https://docs.aws.amazon.com/appsync/latest/devguide/real-time-websocket-client.html) (`graphql-ws`, `connection_init` → `connection_ack` → `start`, keep-alive watchdog, reconnect with backoff, re-starts every subscription with a fresh token). One socket for all subscriptions. |
| WebSocket on Android and in the editor | `System.Net.WebSockets.ClientWebSocket` (`Net/WebSockets/DotNetWebSocket`) |
| WebSocket on WebGL | The browser's `WebSocket` through `Plugins/WebGL/SecretSantaWebSocket.jslib` (`Net/WebSockets/BrowserWebSocket`). `System.Net.WebSockets` doesn't work in WebGL. |
| Timers | `Net/MainThread`: a frame-driven `Delay` and `Tick`. `Task.Delay` needs threads, which WebGL doesn't have. |

## Builds

Menu **Secret Santa → Build → WebGL** or **Android APK**. Output goes to `unity/Builds/` (gitignored).
Batch mode:

```
Unity.exe -batchmode -projectPath unity -buildTarget WebGL -executeMethod SecretSanta.EditorTools.BuildScripts.BuildWebGL -quit
```

WebGL uses Brotli with no decompression fallback, so the host must send `Content-Encoding: br` for
`*.br` files (CloudFront/S3 metadata in week 2).

## Open questions for Agneay (GraphQL contract)

- **Subscriptions only carry the fields the mutation selected.** The client asks for the full `Group`
  in `createGroup`, `joinGroup` and the subscription. The reveal workflow's `openParty` call, and any
  other server-side caller of a subscribed mutation, must select the same fields too, or members get
  `null` for `members`, `status` and so on.
- **Where does `Member.displayName` come from?** `joinGroup` takes only `groupId`. The client assumes the
  resolver reads it from the Cognito token (for example `name`, or the email before the `@`).
- **Is `createGroup` meant to add the organiser as a member?** The client assumes yes.

## Layout

```
Assets/_Project/
  Config/        AwsConfig assets (Local/ is gitignored)
  Editor/        Project setup and scene builders
  Editor/        Project setup, UiBuilder, scene builders, build scripts
  Plugins/WebGL/ Browser WebSocket bridge (.jslib)
  Scenes/        SignIn, Lobby (Reveal, Party to come)
  Scripts/
    Services.cs  One shared auth service and game API for the whole game
    Config/      AwsConfig, AwsConfigProvider
    Net/         UnityWebRequest helper, MainThread, WebSockets/, GraphQL/
    Auth/        Cognito sign-in, mock sign-in, in-memory session
    Api/         Schema types, ISecretSantaApi, AppSync and mock versions
    Features/    One folder per screen (SignIn, Lobby)
```
