// The server remains the authority; missing or expired permissions hide the link.
export async function checkAdminAccess(keycloak, environment) {
  try {
    await keycloak.updateToken(30);
    const url = new URL(`/admin/realms/${encodeURIComponent(environment.realm)}`, environment.serverBaseUrl);
    if (url.origin !== location.origin) return false;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${keycloak.token}` },
      credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    return response.ok;
  } catch { return false; }
}
