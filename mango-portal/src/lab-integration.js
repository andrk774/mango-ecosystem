import {opsAccess} from './ops-access.js';
import {labConfiguration} from './configuration.js';
import {escape as e} from './security.js';

// An explicit origin allowlist. Never accept wildcards, credentials or paths.
export function labParent(raw, configured) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.origin !== raw) return null;
    return configured.split(',').map(x => x.trim()).includes(raw) ? raw : null;
  } catch { return null; }
}

export function labFramePolicy(parent) {
  return "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors " + parent;
}

export function createLabIntegration({redis, owners, agentToken, embedOrigins = ''}) {
  return async (req, res, url, session) => {
    if (!['/lab/integration', '/lab/integration/status'].includes(url.pathname)) return false;
    res.setHeader('Cache-Control', 'no-store');
    const parent = labParent(url.searchParams.get('parent'), embedOrigins);
    if (!parent || req.method !== 'GET') {
      res.writeHead(403, {'Content-Type': 'text/plain; charset=utf-8'});
      res.end('Подключение лаборатории запрещено');
      return true;
    }
    if (url.pathname.endsWith('/status')) {
      const access = opsAccess(session, owners);
      const ready = access === 200 && (await labConfiguration(redis, agentToken)).ready;
      res.writeHead(200, {'Content-Type': 'application/json'});
      // No device identities, command history, CSRF tokens or credentials leave Mango.
      res.end(JSON.stringify({ready, loginRequired: access === 303}));
      return true;
    }
    res.setHeader('Content-Security-Policy', labFramePolicy(parent));
    res.removeHeader('X-Frame-Options');
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
    res.end(`<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="lab-parent" content="${e(parent)}"><title>Подключение лаборатории</title><script type="module" src="/lab-integration.js"></script></head><body></body></html>`);
    return true;
  };
}
