import {readFileSync} from 'node:fs';
// A stale/missing snapshot must never fall back to the legacy allowlist.
export function centralOwner(subject, file, issuer, now=Date.now()) {
 try {
  const data=JSON.parse(readFileSync(file,'utf8'));
  return typeof subject==='string' && data.issuer===issuer && Number.isFinite(data.expires)
   && data.expires*1000>now && data.expires*1000<=now+120000
   && Array.isArray(data.subjects) && data.subjects.includes(subject);
 } catch { return false; }
}
