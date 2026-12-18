# Hosting & Addressables (AWS Account B)

This project's WebGL build and remote Addressables are hosted on **S3 + CloudFront (OAC) + AWS WAF** in **AWS Account B**, provisioned via CDK in [unity/infra](infra/).

## 1. Deploy Hosting Infrastructure (CDK)

The S3 bucket and CloudFront distribution deploy to your Account B Region (`CDK_DEFAULT_REGION` or `-c region=<REGION>`). When WAF is enabled for demo week, `SecretSantaWafStack` deploys to `us-east-1` (required for CloudFront WAF Web ACLs).

From `unity/infra/`:

```powershell
npm install
npx cdk bootstrap   # first time only in Account B (and us-east-1 if enabling WAF)
npx cdk deploy --all
```

WAF is **off by default** (`"enableWaf": "false"` in `cdk.json`) to avoid monthly charges until demo week. Enable it for demo week with:

```powershell
npx cdk deploy --all -c enableWaf=true
```

## 2. Build WebGL

In Unity:
- Menu **Secret Santa > Rebuild All Scenes** (`SignIn`, `Lobby`, `Reveal`, `Party`).
- Menu **Secret Santa > Build > WebGL** (outputs to `unity/Builds/WebGL/`).

WebGL uses **Brotli** compression with `decompressionFallback = false` (configured in `ProjectSetup.cs`).

## 3. Upload WebGL to S3 & Invalidate CloudFront

Use the `BucketName` and `DistributionId` printed by `cdk deploy`:

```powershell
# 1. HTML, JS loader, and uncompressed assets
aws s3 sync unity/Builds/WebGL s3://<BUCKET>/ --exclude "Build/*.br" --delete

# 2. Brotli-compressed WebGL files (must carry Content-Encoding: br and exact Content-Type)
aws s3 cp unity/Builds/WebGL/Build/WebGL.framework.js.br s3://<BUCKET>/Build/WebGL.framework.js.br `
  --content-type "application/javascript" --content-encoding "br" --metadata-directive REPLACE

aws s3 cp unity/Builds/WebGL/Build/WebGL.wasm.br s3://<BUCKET>/Build/WebGL.wasm.br `
  --content-type "application/wasm" --content-encoding "br" --metadata-directive REPLACE

aws s3 cp unity/Builds/WebGL/Build/WebGL.data.br s3://<BUCKET>/Build/WebGL.data.br `
  --content-type "application/octet-stream" --content-encoding "br" --metadata-directive REPLACE

# 3. Invalidate CloudFront cache
aws cloudfront create-invalidation --distribution-id <DIST_ID> --paths "/*"
```

## 4. Addressables (Avatars, Ornaments, Music)

1. Install `com.unity.addressables` via Package Manager when splitting remote bundles from the base WebGL build.
2. Set **Remote Build Path** to `ServerData/[BuildTarget]` and **Remote Load Path** to `https://<CLOUDFRONT_DOMAIN>/addressables/[BuildTarget]`.
3. Move `Assets/_Project/Resources/Music/` and avatar/ornament assets into an Addressables remote group, build Addressables, and sync `unity/ServerData/WebGL/` to `s3://<BUCKET>/addressables/WebGL/`.

## 5. Firehose Telemetry

`AnalyticsService` (`Scripts/Analytics/AnalyticsService.cs`) exchanges the signed-in Cognito ID token at the Cognito Identity Pool (`GetId` + `GetCredentialsForIdentity`) and sends SigV4-signed `Firehose_20150804.PutRecordBatch` requests every **10 seconds** to `https://firehose.<region>.amazonaws.com/`. Failed records (`FailedPutCount > 0`) are re-queued and the in-memory queue is capped at 500 events. Fill in `cognitoIdentityPoolId` and `firehoseStreamName` in `AwsConfigLocal.asset`.
