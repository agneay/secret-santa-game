# Chetan Kumar G: Unity client and game delivery

**AWS account:** B · **Folder:** `unity/` · **Pairs with:** Prasanna (realtime party), Agneay (GraphQL)

## You own

- The Unity project and the editor version (Unity 6.7 LTS, agreed by the team)
- Screens: sign-in, lobby and groups, wishlist (with gift ideas), draw status, reveal, party, leaderboard
- Cognito sign-in in Unity, and short-lived credentials from the identity pool
- A GraphQL client for AppSync: queries, mutations and the `onGroupUpdated` subscription over WebSockets
- Sending game events to Firehose
- Addressables (avatars, ornaments, music) and the WebGL build
- Hosting on S3 and CloudFront in account B (WAF only in demo week)
- The art and sound pass

## Tasks by phase

| Phase | Tasks | Done when |
| --- | --- | --- |
| Days 1–2 | Unity project created, Git LFS set up, sign-in screen against Agneay's sandbox Cognito | A test user signs in from the editor |
| Week 1 | Lobby and wishlist over GraphQL; live updates through the subscription; mock party screen | Two editors see each other join a group live |
| Week 2 | Reveal and party scenes; Prasanna's realtime module plugged in; WebGL build hosted on CloudFront | The WebGL build plays the full flow on mocks |
| Week 3 | Art, sound, polish; WAF on; Android build | The demo build is on CloudFront and on an Android phone |

## You hand over

- The WebGL URL and the Addressables catalog URL
- A playable build every week (Android APK plus the WebGL link)

---

## Prompt 0: kickoff (paste first)

```
You are helping me build the Unity client for a hackathon project: "Secret Santa: The Game",
a multiplayer Unity game on AWS. Read README.md and everything in docs/ before doing anything,
especially docs/architecture.md, docs/integration-contracts.md and docs/people/chetan-unity.md.

My role: Unity client and game delivery. I own unity/ and AWS account B (S3 + CloudFront hosting).
Teammates own backend/ (Agneay, account A), party/ (Prasanna, account C) and ai/ (Deeraj, account D).
Don't edit their folders.

Setup:
- Unity 6.7 LTS. Targets: Android and WebGL.
- Backend (from Agneay): AppSync endpoint <APPSYNC_URL>, Cognito user pool <POOL_ID>,
  app client <CLIENT_ID>, identity pool <IDENTITY_POOL_ID>, Region <REGION>.
- The GraphQL schema in docs/integration-contracts.md is the contract. If something is
  missing, tell me so I can ask Agneay. Don't invent fields.

Constraints:
- WebGL can't use every .NET networking API. For each library you suggest, check that it
  works on WebGL as well as on Android, and say how.
- Never put secrets in the project. Cognito config IDs aren't secret, but they still go in
  a ScriptableObject config that a gitignored local copy overrides.
- Hosting costs come out of my $100 of AWS credit, so keep the WebGL build small.

First, propose: the folder structure under unity/Assets, the scenes, the libraries for
Cognito sign-in and GraphQL (HTTP plus the AppSync real-time WebSocket protocol), and the order
of work. Don't write code until I approve the plan.
```

## Prompt 1: project setup and sign-in (days 1–2)

```
Set up unity/ as a clean Unity project: Force Text serialization, visible meta files, Git LFS
rules in .gitattributes for big binaries, and an Assets/_Project folder layout. Then build a
sign-in scene that signs up and signs in against Cognito (user pool <POOL_ID>, client <CLIENT_ID>)
and stores the tokens in memory for the session.
Done when: I can sign up, confirm and sign in from the editor and see my user id.
```

## Prompt 2: GraphQL client and live lobby (week 1)

```
Write a small GraphQL client: queries and mutations over HTTPS with the Cognito ID token, plus
the AppSync real-time WebSocket protocol for subscriptions. It must work on Android and WebGL.
Wire up the lobby: createGroup, joinGroup, myGroups, and onGroupUpdated(groupId) so the member
list updates live. Then the wishlist screen: saveWishlist and myWishlist, with a "Get gift ideas"
button that calls giftIdeas.
Done when: two editors on different accounts see each other join a group within 2 seconds.
```

## Prompt 3: draw, reveal and party scenes (week 2)

```
Build the draw-status screen (organiser sees "Run draw"; everyone else sees the status) and the
reveal scene: when onGroupUpdated shows status REVEALED, call myAssignment and myVoiceLine and
play the clip. Then the party scene: it calls myPartyTicket for {ip, port, playerSessionId} and hands them to
Prasanna's realtime module (party/unity-package or <PATH>). Until that module is ready, use a
mock that fakes three other players.
Done when: the whole flow from sign-in to party runs on mocks.
```

## Prompt 4: telemetry, Addressables and hosting (week 2–3)

```
Add an Analytics helper that sends events in the format of docs/integration-contracts.md,
section 4, to Firehose. Use credentials from the Cognito identity pool, and batch sends every
10 seconds. Move avatars, ornaments and music into Addressables, loaded remotely from
CloudFront. Then write a script, or numbered steps, that uploads the WebGL build and the
Addressables to S3 in account B, sets the right Content-Type and Content-Encoding for compressed
WebGL files, and fronts them with CloudFront.
Done when: the WebGL build loads from the CloudFront URL in Chrome and on a phone.
```

## Prompt 5: polish and demo build (week 3)

```
Review the project for a demo: loading states, error messages when the network fails, a
"waiting for the party" screen, and sound effects. List the 10 most valuable polish items
and do them in order. Then produce the Android build and the final WebGL upload.
```
