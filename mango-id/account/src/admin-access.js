// The server remains the authority; missing or expired permissions hide the link.
export async function checkAdminAccess(keycloak, environment) {
  try {
    await keycloak.updateToken(30);
    if (!keycloak.token || !environment.realm || !environment.serverBaseUrl) return false;
    const url = new URL(`/admin/realms/${encodeURIComponent(environment.realm)}`, environment.serverBaseUrl);
    if (url.origin !== location.origin) return false;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${keycloak.token}` },
      credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok || response.status!==200 || !response.headers.get('content-type')?.toLowerCase().includes('application/json')) return false;
    const result=await response.json();
    return result?.realm===environment.realm;
  } catch { return false; }
}
