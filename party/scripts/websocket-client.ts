/**
 * Minimal Node.js 22 WebSocket test client for Milestone 1 verification.
 * Usage:
 *   npm run ws-client -- --endpoint wss://<id>.execute-api.<region>.amazonaws.com/prod --party <partyId> --token <rawToken> [--message "hello"] [--stay-open]
 */
import { createInterface } from 'node:readline';

interface MinimalWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'error', listener: (event: unknown) => void): void;
  addEventListener(type: 'close', listener: (event: { code: number; reason: string }) => void): void;
}

type WebSocketConstructor = new (url: string) => MinimalWebSocket;

export function buildConnectionUrl(endpoint: string, partyId: string, token: string): string {
  const base = endpoint.trim().replace(/\/+$/, '');
  const url = new URL(base);
  if (url.protocol !== 'wss:' && url.protocol !== 'ws:') {
    throw new Error(`Expected ws:// or wss:// endpoint, got "${url.protocol}"`);
  }
  url.searchParams.set('party', partyId);
  url.searchParams.set('token', token);
  return url.toString();
}

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  return idx >= 0 ? process.argv[idx + 1] : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

async function main(): Promise<void> {
  const endpoint = readArg('--endpoint') ?? process.env.PARTY_WS_ENDPOINT ?? '';
  const partyId = readArg('--party') ?? '';
  const token = readArg('--token') ?? process.env.PARTY_JOIN_TOKEN ?? '';
  const initialMessage = readArg('--message') ?? 'hello from milestone 1 client';
  const stayOpen = hasFlag('--stay-open');

  if (!endpoint || !partyId || !token) {
    console.error(
      'Usage: npm run ws-client -- --endpoint wss://<api-id>.execute-api.<region>.amazonaws.com/prod ' +
        '--party <partyId> --token <rawJoinToken> [--message "hello"] [--stay-open]',
    );
    process.exit(2);
  }

  const WsCtor = (globalThis as unknown as { WebSocket?: WebSocketConstructor }).WebSocket;
  if (!WsCtor) {
    throw new Error('Global WebSocket is unavailable; use Node.js 22+');
  }

  const fullUrl = buildConnectionUrl(endpoint, partyId, token);
  const safeEndpoint = endpoint.trim().replace(/\/+$/, '');
  console.log(`Connecting to ${safeEndpoint} (party=${partyId})...`);

  const ws = new WsCtor(fullUrl);
  let shuttingDown = false;
  let rl: ReturnType<typeof createInterface> | undefined;

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    rl?.close();
    console.log('\nClosing WebSocket connection...');
    try {
      ws.close(1000, 'Client exit');
    } catch {
      process.exit(0);
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  ws.addEventListener('open', () => {
    console.log('Connected.');
    ws.send(JSON.stringify({ action: 'echo', message: initialMessage }));

    if (stayOpen) {
      console.log('Interactive mode: type text and press Enter to send echo, or Ctrl+C to quit.');
      rl = createInterface({ input: process.stdin, output: process.stdout });
      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (trimmed) {
          ws.send(JSON.stringify({ action: 'echo', message: trimmed }));
        }
      });
    }
  });

  ws.addEventListener('message', (event) => {
    console.log('Server:', String(event.data));
    if (!stayOpen) {
      shutdown();
    }
  });

  ws.addEventListener('error', () => {
    console.error('WebSocket error occurred.');
    process.exitCode = 1;
  });

  ws.addEventListener('close', (event) => {
    rl?.close();
    console.log(`Disconnected (code=${event.code}${event.reason ? `, reason=${event.reason}` : ''}).`);
    process.exit(process.exitCode ?? 0);
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error(`Client error: ${(err as Error).message}`);
    process.exit(1);
  });
}
