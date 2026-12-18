import { ManagedPolicy, PermissionsBoundary } from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

/**
 * Applies a pre-created customer-managed IAM permissions boundary to all
 * CloudFormation-synthesized IAM roles within the given Account C stack.
 * The boundary policy itself must already exist in IAM prior to deployment;
 * external CDK bootstrap roles are outside stack scope and unaffected.
 */
export function applyRuntimePermissionsBoundary(
  scope: Construct,
  permissionsBoundaryArn?: string,
): void {
  if (!permissionsBoundaryArn) return;
  const boundary = ManagedPolicy.fromManagedPolicyArn(
    scope,
    'RuntimePermissionsBoundary',
    permissionsBoundaryArn,
  );
  PermissionsBoundary.of(scope).apply(boundary);
}
