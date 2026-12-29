/** Keycloak can group several logins on a single physical device. Only trust a
 * unique current session. Never infer it from recency, IP or browser names. */
export function sessionRows(devices, currentId) {
  if (!Array.isArray(devices)) throw Error('Не удалось прочитать список устройств.');
  const rows = new Map();
  for (const device of devices) {
    if (!Array.isArray(device?.sessions)) throw Error('Не удалось прочитать список сеансов.');
    for (const session of device.sessions) {
      const id = session?.id;
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,256}$/.test(id) || rows.has(id)) {
        throw Error('Не удалось проверить список сеансов. Обновите страницу.');
      }
      rows.set(id, {id, device, session, current: session.current === true || id === currentId});
    }
  }
  const result = [...rows.values()];
  const current = result.filter(r => r.current);
  const confirmed = current.length === 1 && (!currentId || current[0].id === currentId);
  return result.map(row => ({...row, current: confirmed && row.current, other: confirmed && !row.current}))
    .sort((a, b) => Number(b.current) - Number(a.current) || (b.session.started || 0) - (a.session.started || 0));
}

export function canCreatePasskey(browser) {
  return browser?.isSecureContext === true &&
    typeof browser.PublicKeyCredential === 'function' &&
    typeof browser.navigator?.credentials?.create === 'function';
}

// Remember only opaque, per-account fingerprints inside this tab. No session
// IDs, tokens, usernames, addresses or device data go into browser storage.
async function fingerprint(fields) {
  const bytes = new TextEncoder().encode(JSON.stringify(fields));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function sessionMonitor(realm, subject, storage) {
  // Restricted browsers may disable both storage and Web Crypto. In that
  // case the in-memory comparison is still useful, but never persist its keys.
  const secure = !!globalThis.crypto?.subtle;
  const identity = secure ? fingerprint : async fields => JSON.stringify(fields);
  if (!secure) storage = null;
  let trusted;
  let key;
  let active = new Map();
  function persist() {
    try { storage?.setItem(key, JSON.stringify([...trusted].slice(-256))); } catch { /* in-memory fallback */ }
  }
  return {
    async observe(rows) {
      if (!rows.some(r => r.current) || !subject) return [];
      key ??= 'mango:reviewed:' + await identity([realm, subject]);
      if (!trusted) {
        try {
          const raw = JSON.parse(storage?.getItem(key) || '[]');
          if (Array.isArray(raw)) trusted = new Set(raw.slice(-256).filter(value => /^[a-f0-9]{64}$/.test(value)));
        } catch { /* storage is unavailable or invalid */ }
        trusted ??= new Set();
      }
      active = new Map(await Promise.all(rows.map(async row => [
        row.id, await identity([realm, subject, row.id, row.session.started ?? null]),
      ])));
      const current = rows.find(r => r.current);
      const newLogins = [];
      for (const row of rows) {
        const hash = active.get(row.id);
        if (row.current) trusted.add(hash);
        else if (row.other && !trusted.has(hash)) {
          // Existing sessions are presented for review, never described as
          // recent logins unless Keycloak reports a later start time.
          newLogins.push({id: row.id, recent: Number(current.session.started) > 0 &&
            Number(row.session.started) > Number(current.session.started)});
        }
      }
      persist();
      return newLogins;
    },
    acknowledge(id) {
      if (active.has(id)) {
        trusted.add(active.get(id));
        persist();
      }
    },
  };
}

/** Recheck current identity after confirmation and limit the operation to
 * the exact other sessions shown before the dialog opened. */
export async function endOtherSessions(api, currentId, selected) {
  const rows = sessionRows(await api('sessions/devices'), currentId);
  if (!rows.some(row => row.other) && rows.some(row => selected.includes(row.id))) {
    throw Error('Не удалось подтвердить текущий сеанс. Обновите список.');
  }
  const targets = rows.filter(row => row.other && selected.includes(row.id));
  let failures = 0;
  for (const target of targets) {
    try { await api('sessions/' + encodeURIComponent(target.id), {method: 'DELETE'}); }
    catch { failures++; }
  }
  if (failures) throw Error('Некоторые сеансы завершить не удалось. Проверьте обновлённый список.');
  return targets.length;
}
