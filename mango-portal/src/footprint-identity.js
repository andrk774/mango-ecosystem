import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {validSubject} from './owner-access.js';

const services = new Map([
  ['socialnet-web', 'socialnet'], ['mango-messenger-web', 'messenger'],
  ['cloudbox-web', 'cloudbox'], ['account-console', 'id'], ['account', 'id'],
  ['mango-portal', 'portal'],
]);
const kinds = new Map([['LOGIN', 'login'], ['LOGIN_ERROR', 'failed'], ['LOGOUT', 'logout']]);
const pageSize = 100, limit = 500;
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,254}$/.test(value);
const timestamp = value => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;

async function readSecret(path) {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size || stat.size > 4096) throw Error();
    const secret = (await file.readFile('utf8')).trim();
    if (!/^[!-~]{24,4096}$/.test(secret)) throw Error();
    return secret;
  } finally {
    await file.close();
  }
}

// A Keycloak realm's database ID may differ from its name. Never infer the
// mapping from an event, or accept a matching name alongside an unrelated ID.
function sameRealm(row, name, id) {
  const named = row.realmName != null || row.realm != null;
  return (named || row.realmId != null) &&
    (row.realmName == null || row.realmName === name) &&
    (row.realm == null || row.realm === name) &&
    (row.realmId == null || row.realmId === id);
}

// The portal supplies its bounded, issuer-pinned trustedFetch and the subject
// from its own authenticated session. Only the service token is cached.
export function createFootprintIdentity({issuer, send, env = process.env, now = Date.now}) {
  const client = env.MANGO_FOOTPRINT_EVENT_CLIENT;
  const file = env.MANGO_FOOTPRINT_EVENT_SECRET_FILE;
  if (!client && !file) return null;
  const unavailable = async () => { throw Error('identity_events_unavailable'); };
  let root;
  try { root = new URL(issuer); } catch { return unavailable; }
  const path = /^((?:\/[a-zA-Z0-9_-][a-zA-Z0-9._-]*)*)\/realms\/([a-zA-Z0-9_-][a-zA-Z0-9._-]{0,254})\/?$/.exec(root.pathname);
  if (!path || root.protocol !== 'https:' || root.username || root.password || root.search || root.hash ||
      root.href !== String(issuer) || typeof send !== 'function' || !identifier(client) ||
      typeof file !== 'string' || !isAbsolute(file) || file.includes('\0')) return unavailable;
  const [, prefix, realm] = path;
  const realmId = env.MANGO_FOOTPRINT_REALM_ID || realm;
  if (!identifier(realmId)) return unavailable;
  const base = root.origin + prefix;
  const realmURL = base + '/realms/' + realm;
  const eventURL = base + '/admin/realms/' + realm + '/events';

  let cached, pending;
  async function request(url, options) {
    if (url.origin !== root.origin || url.protocol !== 'https:') throw Error();
    const response = await send(url, {...options, redirect: 'error', cache: 'no-store'});
    if (response.status !== 200 || response.redirected ||
        response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') throw Error();
    return response.json();
  }
  async function issue() {
    const start = now();
    const result = await request(new URL(realmURL + '/protocol/openid-connect/token'), {
      method: 'POST', signal: AbortSignal.timeout(3000),
      body: new URLSearchParams({
        grant_type: 'client_credentials', client_id: client, client_secret: await readSecret(file),
      }),
    });
    const token = result?.access_token;
    if (typeof token !== 'string' || token.length > 16384 || !/^[A-Za-z0-9._~+/-]+=*$/.test(token) ||
        (result.token_type !== undefined &&
         (typeof result.token_type !== 'string' || result.token_type.toLowerCase() !== 'bearer'))) throw Error();
    if (Number.isSafeInteger(result.expires_in) && result.expires_in > 5) {
      cached = {token, until: start + Math.min(60, result.expires_in - 5) * 1000};
    }
    return token;
  }
  function accessToken() {
    if (cached && cached.until > now()) return cached.token;
    pending ??= issue().finally(() => { pending = undefined; });
    return pending;
  }

  return async (sub, sinceMs) => {
    let token;
    try {
      const until = now();
      const signal = AbortSignal.timeout(5000);
      if (!validSubject(sub) || !timestamp(sinceMs) || !timestamp(until) || sinceMs > until) throw Error();
      const url = new URL(eventURL);
      url.searchParams.set('user', sub);
      for (const type of kinds.keys()) url.searchParams.append('type', type);
      url.searchParams.set('dateFrom', String(sinceMs));
      url.searchParams.set('dateTo', String(until));
      url.searchParams.set('direction', 'desc');
      url.searchParams.set('max', String(pageSize));
      const events = new Map();
      let truncated = false;
      token = await accessToken();
      for (let first = 0; first < limit; first += pageSize) {
        url.searchParams.set('first', String(first));
        const rows = await request(new URL(url), {method: 'GET', signal, headers: {authorization: 'Bearer ' + token}});
        if (!Array.isArray(rows) || rows.length > pageSize) throw Error();
        for (const row of rows) {
          const kind = kinds.get(row?.type);
          const service = services.get(row?.clientId);
          // The portal itself records its completed sign-ins and sign-outs.
          if (!kind || !service || (service === 'portal' && kind !== 'failed') ||
              row.userId !== sub || !timestamp(row.time) || row.time < sinceMs || row.time > until) continue;
          if (!sameRealm(row, realm, realmId)) {
            truncated = true;
            continue;
          }
          const key = validSubject(row.id) ? ['id', row.id] : ['time', row.time, row.type, row.clientId];
          const id = createHash('sha256').update(JSON.stringify(['footprint-v1', realmURL, sub, key])).digest('hex');
          if (!events.has(id)) events.set(id, {kind, service, at: row.time, id});
        }
        if (rows.length < pageSize) break;
        if (first + pageSize === limit) truncated = true;
      }
      return {events: [...events.values()].sort((a, b) => b.at - a.at), truncated};
    } catch {
      if (cached?.token === token) cached = undefined;
      // Never expose transport errors, which can contain user IDs or secrets.
      return unavailable();
    }
  };
}
