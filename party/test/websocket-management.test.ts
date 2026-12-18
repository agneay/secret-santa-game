import { ApiGatewayManagementApiClient, GoneException } from '@aws-sdk/client-apigatewaymanagementapi';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createConnectionSender, managementEndpointFromContext } from '../lambda/utils/websocket-management';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('websocket-management utilities', () => {
  it('builds a valid https://{domain}/{stage} endpoint and rejects missing inputs', () => {
    expect(managementEndpointFromContext('abc123.execute-api.ap-south-1.amazonaws.com', 'prod')).toBe(
      'https://abc123.execute-api.ap-south-1.amazonaws.com/prod',
    );
    expect(managementEndpointFromContext('https://abc.execute-api.us-east-1.amazonaws.com/', '/prod/')).toBe(
      'https://abc.execute-api.us-east-1.amazonaws.com/prod',
    );
    expect(() => managementEndpointFromContext('', 'prod')).toThrow(/without domainName and stage/);
    expect(() => managementEndpointFromContext('example.com', '')).toThrow(/without domainName and stage/);
  });

  it('returns sent on success, gone on GoneException, and rethrows unexpected errors', async () => {
    const sendSpy = vi.spyOn(ApiGatewayManagementApiClient.prototype, 'send');
    sendSpy.mockResolvedValueOnce({} as never);

    const sender = createConnectionSender('https://abc.execute-api.ap-south-1.amazonaws.com/prod');
    await expect(sender.postToConnection('conn-1', { type: 'echo' })).resolves.toBe('sent');

    sendSpy.mockRejectedValueOnce(new GoneException({ message: 'Gone', $metadata: {} }));
    await expect(sender.postToConnection('conn-1', { type: 'echo' })).resolves.toBe('gone');

    const fatal = new Error('Throttle');
    fatal.name = 'TooManyRequestsException';
    sendSpy.mockRejectedValueOnce(fatal);
    await expect(sender.postToConnection('conn-1', { type: 'echo' })).rejects.toThrow('Throttle');

    sendSpy.mockResolvedValueOnce({} as never);
    await expect(sender.deleteConnection?.('conn-old')).resolves.toBe('deleted');

    sendSpy.mockRejectedValueOnce(new GoneException({ message: 'Gone', $metadata: {} }));
    await expect(sender.deleteConnection?.('conn-old')).resolves.toBe('gone');
  });
});
