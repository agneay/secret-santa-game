import {
  ApiGatewayManagementApiClient,
  DeleteConnectionCommand,
  GoneException,
  PostToConnectionCommand,
} from '@aws-sdk/client-apigatewaymanagementapi';

export interface ConnectionSender {
  postToConnection(connectionId: string, payload: unknown): Promise<'sent' | 'gone'>;
  deleteConnection?(connectionId: string): Promise<'deleted' | 'gone'>;
}

/**
 * Builds the API Gateway Management API endpoint from WebSocket requestContext:
 * https://{domainName}/{stage}
 */
export function managementEndpointFromContext(domainName: string, stage: string): string {
  const cleanDomain = domainName.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const cleanStage = stage.trim().replace(/^\/+|\/+$/g, '');
  if (!cleanDomain || !cleanStage) {
    throw new Error('Cannot build WebSocket management endpoint without domainName and stage');
  }
  return `https://${cleanDomain}/${cleanStage}`;
}

export function createConnectionSender(endpoint: string): ConnectionSender {
  const client = new ApiGatewayManagementApiClient({ endpoint });
  return {
    async postToConnection(connectionId: string, payload: unknown): Promise<'sent' | 'gone'> {
      try {
        await client.send(
          new PostToConnectionCommand({
            ConnectionId: connectionId,
            Data: Buffer.from(JSON.stringify(payload), 'utf8'),
          }),
        );
        return 'sent';
      } catch (err) {
        if (err instanceof GoneException || (err as { name?: string }).name === 'GoneException') {
          return 'gone';
        }
        throw err;
      }
    },
    async deleteConnection(connectionId: string): Promise<'deleted' | 'gone'> {
      try {
        await client.send(new DeleteConnectionCommand({ ConnectionId: connectionId }));
        return 'deleted';
      } catch (err) {
        if (err instanceof GoneException || (err as { name?: string }).name === 'GoneException') {
          return 'gone';
        }
        throw err;
      }
    },
  };
}
