import {centralOwner,validSubject} from './owner-access.js';
// Deliberately ignore role names and flags provided by user-facing profiles.
export function opsAccess(session,owners) {
  if (!session) return 303;
  if (!validSubject(session.sub)) return 403;
  if (process.env.MANGO_OWNER_FILE) {
    return centralOwner(session.sub,process.env.MANGO_OWNER_FILE,process.env.OIDC_ISSUER) ? 200 : 403;
  }
  return owners instanceof Set && owners.has(session.sub) ? 200 : 403;
}
