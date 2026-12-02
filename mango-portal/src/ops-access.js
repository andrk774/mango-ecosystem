import {centralOwner} from './owner-access.js';
// Only server-side sessions and explicitly assigned OIDC subjects grant access.
export function opsAccess(session, owners) {
  if (!session) return 303;
  if(process.env.MANGO_OWNER_FILE) return centralOwner(session.sub,process.env.MANGO_OWNER_FILE,process.env.OIDC_ISSUER)?200:403;
  return typeof session.sub === 'string' && owners.has(session.sub) ? 200 : 403;
}
