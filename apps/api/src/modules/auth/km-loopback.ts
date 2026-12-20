import { createServer, Server } from 'node:http';
import { ServiceUnavailableException } from '@nestjs/common';

export const kmLoopback = 'http://127.0.0.1:43827/auth/dingtalk/callback';
const pending = new Map<string, NodeJS.Timeout>();
let listener: Promise<Server> | undefined;

export function callbackLocation(raw: string, home: string, valid: (state: string) => boolean) {
  const target = new URL(raw, kmLoopback);
  const expected = new URL(kmLoopback);
  const state = target.searchParams.get('state');
  if (target.origin !== expected.origin || target.pathname !== expected.pathname || !state || !valid(state)) return;
  const code = target.searchParams.get('code') || target.searchParams.get('authCode') || '';
  const dest = new URL('/login', home);
  // Keep the authorization code out of HTTP access logs and referrers.
  dest.hash = new URLSearchParams({ kmState: state, code }).toString();
  return { location: dest.href, state };
}

function release(state: string) {
  clearTimeout(pending.get(state));
  pending.delete(state);
  if (!pending.size && listener) {
    const current = listener;
    listener = undefined;
    void current.then(server => server.close());
  }
}

// KM Media intercepts this navigation inside Electron. A browser needs a real loopback listener.
export async function prepareLoopback(state: string) {
  if (process.env.KM_DINGTALK_REDIRECT_URI !== kmLoopback) return;
  const home = process.env.CLIENT_HOME_PATH || '';
  if (process.env.NODE_ENV !== 'development' || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(home)) {
    throw new ServiceUnavailableException('本地钉钉回调仅支持本机开发环境，请检查 CLIENT_HOME_PATH');
  }
  if (!listener) {
    listener = new Promise<Server>((resolve, reject) => {
      const server = createServer((req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Connection', 'close');
        if (req.method === 'GET' && req.headers.host === '127.0.0.1:43827') {
          try {
            const result = callbackLocation(req.url || '/', home, state => pending.has(state));
            if (result) {
              res.writeHead(303, { Location: result.location }).end();
              release(result.state);
              return;
            }
          } catch { /* Reject malformed requests without logging the callback URL. */ }
        }
        res.writeHead(400).end('Invalid or expired callback');
      });
      server.once('error', () => {
        listener = undefined;
        reject(new ServiceUnavailableException('本地钉钉回调端口 43827 不可用，请检查端口占用后重试'));
      });
      server.listen(43827, '127.0.0.1', () => resolve(server));
    });
  }
  await listener;
  pending.set(state, setTimeout(() => release(state), 300000).unref());
}
