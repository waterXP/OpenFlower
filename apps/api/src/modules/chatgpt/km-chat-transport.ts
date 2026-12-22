import { Agent } from 'node:https';
import { resolvePublicAddresses } from '@/common/utils/publicHttpTarget';
import { kmModelOrigins } from '../auth/km-models';

const gatewayOrigins = new Set(kmModelOrigins.values());
const lifetimeMs = 120_000;
type Transport = { proxy: false; httpsAgent: Agent };
const pools = new Map<string, { transport: Transport; expires: number }>();
const pending = new Map<string, Promise<Transport>>();

async function createTransport(origin: string): Promise<Transport> {
  const { hostname } = new URL(origin);
  const addresses = await resolvePublicAddresses(hostname);
  // Pin connections to the validated answers while preserving the URL hostname
  // for TLS. A second system lookup here could produce a different address.
  const httpsAgent = new Agent({
    keepAlive: true,
    maxFreeSockets: 4,
    timeout: 60_000,
    lookup(host, options, callback) {
      const family = options.family === 'IPv4' ? 4 : options.family === 'IPv6' ? 6 : options.family;
      const matches = addresses.filter(item => !family || item.family === family);
      queueMicrotask(() => {
        if (host !== hostname || !matches.length) return callback(new Error('网关地址不匹配'), []);
        if (options.all) return callback(null, matches);
        callback(null, matches[0].address, matches[0].family);
      });
    },
  });
  const transport = { proxy: false as const, httpsAgent };
  pools.set(origin, { transport, expires: Date.now() + lifetimeMs });
  return transport;
}

// Only the fixed KM endpoints are pooled. Credentials stay on individual requests.
export function kmChatTransport(origin: string): Promise<Transport> | undefined {
  if (!gatewayOrigins.has(origin)) return undefined;
  const pool = pools.get(origin);
  if (pool && pool.expires > Date.now()) return Promise.resolve(pool.transport);
  // Let old sockets drain naturally, including requests still streaming.
  pools.delete(origin);
  let lookup = pending.get(origin);
  if (!lookup) {
    lookup = createTransport(origin).finally(() => pending.delete(origin));
    pending.set(origin, lookup);
  }
  return lookup;
}

export function warmKmChatGateways(models: { type: string; systemCode: string; id: string }[], visible: Set<string>) {
  const origins = new Set(models.filter(m => m.type === 'chat' && visible.has(m.id)).map(m => kmModelOrigins.get(m.systemCode)));
  for (const origin of origins) {
    // Listing models must still work if DNS fails. The actual request retries the lookup.
    if (origin) void kmChatTransport(origin)?.catch(() => undefined);
  }
}
