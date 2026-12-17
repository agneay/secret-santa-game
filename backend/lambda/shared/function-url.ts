/**
 * Lambda function URLs look like https://<id>.lambda-url.<region>.on.aws/.
 * No dependencies, so both the Lambdas and the CDK config can use it.
 */
const FUNCTION_URL_HOST = /^[a-z0-9]+\.lambda-url\.([a-z]{2}(?:-[a-z]+)+-\d+)\.on\.aws$/;

/** The Region in a Lambda function URL's hostname, e.g. ap-southeast-2. */
export function regionFromFunctionUrl(hostname: string): string {
  const match = FUNCTION_URL_HOST.exec(hostname.toLowerCase());
  if (!match) {
    throw new Error(`Not a Lambda function URL hostname: ${hostname}`);
  }
  return match[1];
}
