import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from 'aws-cdk-lib';
import { AccountPrincipal, ArnPrincipal, IPrincipal, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Architecture, FunctionUrlAuthType, Runtime } from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { BlockPublicAccess, Bucket, BucketEncryption, HttpMethods } from 'aws-cdk-lib/aws-s3';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';
import * as path from 'path';

export interface AiStackProps extends StackProps {
  stage: string;
  /** Return contract-shaped mock answers without calling Bedrock or Polly. */
  mock: boolean;
  modelId: string;
  voiceId: string;
  /** Fall back to Google's Gemini API for /ideas when Bedrock fails. Creates the key's secret. */
  geminiFallback: boolean;
  geminiModel: string;
  /** Browser origins (e.g. the WebGL build on CloudFront) allowed to GET voice clips through presigned URLs. */
  corsOrigins: string[];
  /** Account A. Used only when no role ARNs are given yet. */
  callerAccountId: string;
  /** Account A roles allowed to call: GiftIdeasRoleArn, VoiceLineRoleArn, the reveal workflow role. */
  callerRoleArns: string[];
}

export class AiStack extends Stack {
  constructor(scope: Construct, id: string, props: AiStackProps) {
    super(scope, id, props);
    const isDemo = props.stage === 'demo';

    // Private bucket: cached gift ideas (24 h) and Polly clips. Never public; reads go through presigned URLs.
    const bucket = new Bucket(this, 'AiCache', {
      blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      encryption: BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: isDemo ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      autoDeleteObjects: !isDemo,
      // WebGL players download their clip straight from S3; the browser needs CORS for that.
      // Reads still need a presigned URL: CORS only lets the listed sites see the response.
      cors: props.corsOrigins.length
        ? [
            {
              allowedOrigins: props.corsOrigins,
              allowedMethods: [HttpMethods.GET, HttpMethods.HEAD],
              allowedHeaders: ['Range'],
              exposedHeaders: ['Content-Length', 'Content-Range', 'Content-Type', 'ETag'],
              maxAge: 3600,
            },
          ]
        : undefined,
      lifecycleRules: [
        { prefix: 'ideas/', expiration: Duration.days(1) },
        { prefix: 'voice/', expiration: Duration.days(30) },
      ],
    });

    const fn = new NodejsFunction(this, 'AiApi', {
      entry: path.join(__dirname, '../lambda/handler.ts'),
      runtime: Runtime.NODEJS_22_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.seconds(20),
      logGroup: new LogGroup(this, 'AiApiLogs', { retention: RetentionDays.ONE_WEEK, removalPolicy: RemovalPolicy.DESTROY }),
      environment: {
        BUCKET: bucket.bucketName,
        MODEL_ID: props.modelId,
        VOICE_ID: props.voiceId,
        MOCK: props.mock ? 'true' : 'false',
      },
      bundling: { minify: true, sourceMap: true, target: 'node22' },
    });

    bucket.grantReadWrite(fn, 'ideas/*');
    bucket.grantReadWrite(fn, 'voice/*');
    fn.addToRolePolicy(
      new PolicyStatement({
        actions: ['bedrock:InvokeModel'],
        resources: [`arn:aws:bedrock:${this.region}::foundation-model/${props.modelId}`],
      }),
    );
    fn.addToRolePolicy(new PolicyStatement({ actions: ['polly:SynthesizeSpeech'], resources: ['*'] }));

    if (props.geminiFallback) {
      // CDK creates the secret with a random placeholder; set the real key once (see README).
      // Until then Gemini calls fail and /ideas returns the curated list, as before.
      const geminiKey = new Secret(this, 'GeminiApiKey', {
        description: 'Google Gemini API key for the /ideas fallback. Set the value by hand; never commit it.',
        removalPolicy: isDemo ? RemovalPolicy.RETAIN : RemovalPolicy.DESTROY,
      });
      geminiKey.grantRead(fn);
      fn.addEnvironment('GEMINI_SECRET_ARN', geminiKey.secretArn);
      fn.addEnvironment('GEMINI_MODEL', props.geminiModel);
      new CfnOutput(this, 'GeminiSecretName', { value: geminiKey.secretName, description: 'Put the Gemini API key here' });
    }

    const url = fn.addFunctionUrl({ authType: FunctionUrlAuthType.AWS_IAM });

    // Resource policy: only account A's roles may call the URL (both actions are needed for function URLs).
    const principals: IPrincipal[] = props.callerRoleArns.length
      ? props.callerRoleArns.map((arn) => new ArnPrincipal(arn))
      : props.callerAccountId
        ? [new AccountPrincipal(props.callerAccountId)]
        : [];
    principals.forEach((principal, i) => {
      fn.addPermission(`CallerUrl${i}`, {
        principal,
        action: 'lambda:InvokeFunctionUrl',
        functionUrlAuthType: FunctionUrlAuthType.AWS_IAM,
      });
      fn.addPermission(`CallerInvoke${i}`, { principal, action: 'lambda:InvokeFunction' });
    });

    new CfnOutput(this, 'AiBaseUrl', {
      value: url.url, // ends in '/'; the handler accepts both /ideas and //ideas
      description: 'Give to Agneay as the backend context value aiBaseUrl',
    });
    new CfnOutput(this, 'AiAccountId', { value: this.account, description: 'Give to Agneay as aiAccountId' });
    new CfnOutput(this, 'VoiceCorsOrigins', { value: props.corsOrigins.join(',') || 'none' });
    new CfnOutput(this, 'AiMode', { value: props.mock ? 'mock' : props.geminiFallback ? 'live (Bedrock, then Gemini)' : 'live' });
    new CfnOutput(this, 'AllowedCallers', {
      value: principals.length ? props.callerRoleArns.join(',') || props.callerAccountId : 'none (same-account only)',
    });
  }
}
