import { App } from 'aws-cdk-lib';
import { HostingStack } from '../lib/hosting-stack';

const app = new App();
const enableWaf = app.node.tryGetContext('enableWaf') !== false;

// CloudFront WAF Web ACLs must live in us-east-1.
new HostingStack(app, 'SecretSantaHostingStack', {
  env: { region: 'us-east-1' },
  enableWaf,
});
