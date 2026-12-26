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

// Pages and feature handlers only need the principal, display name and CSRF
// value. Keep the full OIDC record (including idToken) inside session handling.
export function requestSession(record, cookieId, owners) {
  if (!validSubject(record?.sub) || typeof cookieId !== 'string' || !cookieId ||
      record.id !== cookieId || typeof record.csrf !== 'string' || !record.csrf.trim()) return null;
  return {
    sub:record.sub,
    name:typeof record.name === 'string' && record.name.trim() ? record.name : 'Mango',
    csrf:record.csrf,
    isOps:opsAccess(record, owners) === 200,
  };
}
