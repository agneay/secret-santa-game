# Hosting & Addressables (AWS Account B)

This project's WebGL build and remote Addressables are hosted on **S3 + CloudFront** in **AWS Account B** (with **AWS WAF** attached in demo week).

## 1. Build WebGL

In Unity:
- Menu **Secret Santa > Rebuild All Scenes** (ensures `SignIn`, `Lobby`, `Reveal`, `Party` are in Build Settings).
- Menu **Secret Santa > Build > WebGL** (outputs to `unity/Builds/WebGL/`).

Or batch mode:
```powershell
Unity.exe -batchmode -nographics -projectPath unity -buildTarget WebGL -executeMethod SecretSanta.EditorTools.BuildScripts.BuildWebGL -quit
```

WebGL uses **Brotli** compression with `decompressionFallback = false` (configured in `ProjectSetup.cs`).

## 2. Upload WebGL to S3 with Brotli Headers

Replace `<BUCKET>` with your Account B S3 bucket name:

```powershell
# 1. HTML, JS loader, and uncompressed assets
aws s3 sync unity/Builds/WebGL s3://<BUCKET>/ `
  --exclude "Build/*.br" --delete

# 2. Brotli-compressed WebGL files (must carry Content-Encoding: br and exact Content-Type)
aws s3 cp unity/Builds/WebGL/Build/WebGL.framework.js.br s3://<BUCKET>/Build/WebGL.framework.js.br `
  --content-type "application/javascript" --content-encoding "br" --metadata-directive REPLACE

aws s3 cp unity/Builds/WebGL/Build/WebGL.wasm.br s3://<BUCKET>/Build/WebGL.wasm.br `
  --content-type "application/wasm" --content-encoding "br" --metadata-directive REPLACE

aws s3 cp unity/Builds/WebGL/Build/WebGL.data.br s3://<BUCKET>/Build/WebGL.data.br `
  --content-type "application/octet-stream" --content-encoding "br" --metadata-directive REPLACE
```

## 3. CloudFront & WAF

1. Create a CloudFront distribution pointing to the S3 bucket (Origin Access Control / OAC, bucket private).
2. Set **Default root object** to `index.html`.
3. Enable **Viewer Protocol Policy: Redirect HTTP to HTTPS**.
4. Invalidate `/*` after each WebGL upload:
   ```powershell
   aws cloudfront create-invalidation --distribution-id <DIST_ID> --paths "/*"
   ```
5. Attach an **AWS WAF** Web ACL (AWSManagedRulesCommonRuleSet + rate limiting) during demo week.

## 4. Addressables (Avatars, Ornaments, Music)

1. Install `com.unity.addressables` via Package Manager when ready to split remote bundles from the base WebGL build.
2. Set **Remote Build Path** to `ServerData/[BuildTarget]` and **Remote Load Path** to `https://<CLOUDFRONT_DOMAIN>/addressables/[BuildTarget]`.
3. Move `Assets/_Project/Resources/Music/` and avatar/ornament assets into an Addressables remote group, build Addressables, and sync `unity/ServerData/WebGL/` to `s3://<BUCKET>/addressables/WebGL/`.

## 5. Firehose Telemetry

`AnalyticsService` (`Scripts/Analytics/AnalyticsService.cs`) batches game events (`app_open`, `sign_in`, `group_joined`, `wishlist_saved`, `draw_run`, `reveal_opened`, `party_joined`, `minigame_finished`) every **10 seconds** in the format of `docs/integration-contracts.md` section 4. Fill in `firehoseStreamName` and `firehoseEndpoint` in `AwsConfigLocal.asset`.
