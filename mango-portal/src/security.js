import { readFileSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { Agent, fetch } from 'undici';
import { randomBytes, timingSafeEqual } from 'node:crypto';

export const random = () => randomBytes(32).toString('base64url');
export const equal = (a, b) => typeof a === 'string' && typeof b === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
export const escape = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function secret(env, name) {
  const result = env[name + '_FILE'] ? readFileSync(env[name + '_FILE'], 'utf8').trim() : env[name];
  if (!result || result.length < 24) throw new Error(name + ' must contain at least 24 characters');
  return result;
}
export function httpsURL(value) {
  const u = new URL(value);
  if (u.protocol !== 'https:' || u.username || u.password || u.hash || u.search || (u.port && u.port !== '443')) throw new Error('Expected canonical HTTPS URL');
  return u;
}
export function publicIP(ip) {
  if (isIP(ip) !== 4) return false; // IPv6 disabled until a complete range policy is supplied.
  const [a,b] = ip.split('.').map(Number);
  return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && [0,168].includes(b)) || (a === 198 && [18,19,51].includes(b)) || (a === 203 && b === 0));
}
export function trustedFetch(issuer, trustedIPs = []) {
  const origin = httpsURL(issuer).origin;
  for (const ip of trustedIPs) {
    const [a,b]=ip.split('.').map(Number);
    if (isIP(ip)!==4 || !(a===10 || (a===172&&b>=16&&b<=31) || (a===192&&b===168))) throw new Error('Only explicit RFC1918 trusted IPs are allowed');
  }
  const dispatcher = new Agent({connect: {lookup(host, options, callback) {
    lookup(host, {all:true}).then(addresses => {
      if (!addresses.length || addresses.some(({address}) => !publicIP(address) && !trustedIPs.includes(address))) throw new Error('OIDC destination denied');
      const allowed = addresses.filter(a => a.family === 4);
      if (!allowed.length) throw new Error('No permitted IPv4 destination');
      callback(null, options.all ? allowed : allowed[0].address, allowed[0].family);
    }).catch(callback);
  }}});
  return async (input, init = {}) => {
    const u = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (u.origin !== origin || u.username || u.password || u.hash) throw new Error('OIDC endpoint origin mismatch');
    const response = await fetch(u, {...init, dispatcher, redirect:'error', signal: AbortSignal.any([AbortSignal.timeout(10000), ...(init.signal ? [init.signal] : [])])});
    // Buffer bounded discovery/JWKS/token responses; prevents unbounded response allocation.
    const parts=[]; let size=0;
    for await (const part of response.body ?? []) { size += part.length; if(size > 1048576) throw new Error('OIDC response too large'); parts.push(Buffer.from(part)); }
    return new Response(Buffer.concat(parts), {status:response.status, statusText:response.statusText, headers:response.headers});
  };
}
export function validateLogout(p, now = Math.floor(Date.now()/1000)) {
  if (!Number.isInteger(p.iat) || p.iat > now + 30 || p.iat < now - 120 || typeof p.jti !== 'string' || !p.jti || p.jti.length > 256 || 'nonce' in p) throw new Error('Invalid logout claims');
  const event = p.events?.['http://schemas.openid.net/event/backchannel-logout'];
  if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error('Missing logout event');
  if (!(typeof p.sid === 'string' && p.sid) && !(typeof p.sub === 'string' && p.sub)) throw new Error('Missing logout target');
  return p;
}
