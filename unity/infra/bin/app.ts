import { App, Tags } from 'aws-cdk-lib';
import { HostingStack } from '../lib/hosting-stack';
import { WafStack } from '../lib/waf-stack';

const app = new App();
Tags.of(app).add('project', 'secret-santa');
Tags.of(app).add('owner', 'chetan');

const enableWaf = String(app.node.tryGetContext('enableWaf') ?? 'false') === 'true';
const region = String(app.node.tryGetContext('region') ?? process.env.CDK_DEFAULT_REGION ?? 'us-east-1');

const waf = enableWaf
  ? new WafStack(app, 'SecretSantaWafStack', {
      env: { region: 'us-east-1' },
      crossRegionReferences: true,
    })
  : undefined;

new HostingStack(app, 'SecretSantaHostingStack', {
  env: { region },
  crossRegionReferences: true,
  webAclArn: waf?.webAclArn,
});
