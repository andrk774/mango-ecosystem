import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {sessionMonitor, sessionRows, endOtherSessions} from './session-monitor.js';
import {formatTime, services} from './model.js';

const devicePage = 'account-security/device-activity';

export function useAccountSessions(api, realm, subject, currentId) {
  const monitor = useMemo(() => {
    let store;
    try { store = window.sessionStorage; } catch { /* disabled by the browser */ }
    return sessionMonitor(realm, subject, store);
  }, [realm, subject]);
  const [snapshot, setSnapshot] = useState({rows: null, notices: [], error: ''});
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    if (!subject) return;
    const request = ++generation.current;
    try {
      const rows = sessionRows(await api('sessions/devices'), currentId);
      if (generation.current !== request) return;
      const notices = await monitor.observe(rows);
      if (generation.current === request) setSnapshot({rows, notices, error: ''});
    } catch {
      if (generation.current === request) setSnapshot(previous => ({
        ...previous, error: 'Не удалось обновить список сеансов. Проверьте подключение и повторите попытку.',
      }));
    }
  }, [api, subject, currentId, monitor]);
  useEffect(() => {
    setSnapshot({rows: null, notices: [], error: ''});
    const visible = () => { if (!document.hidden && navigator.onLine !== false) refresh(); };
    refresh();
    const timer = setInterval(visible, 60000);
    window.addEventListener('online', visible);
    document.addEventListener('visibilitychange', visible);
    return () => {
      generation.current++;
      clearInterval(timer);
      window.removeEventListener('online', visible);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [refresh]);
  function acknowledge(id) {
    monitor.acknowledge(id);
    setSnapshot(previous => ({...previous, notices: previous.notices.filter(n => n.id !== id)}));
  }
  return {...snapshot, refresh, currentId, acknowledge, api};
}

export function LoginNotice({sessions, page, go}) {
  if (!sessions.notices.length || page === devicePage) return null;
  return <section className="session-notice" role="alert">
    <div><strong>{sessions.notices.some(item => item.recent) ? 'Замечен новый вход в Mango ID' : 'Есть непроверенные сеансы Mango ID'}</strong>
      <p>Проверьте устройства. Если вход был не ваш, завершите сеанс и смените пароль.</p>
    </div>
    <button onClick={() => go(devicePage)}>Проверить устройства</button>
  </section>;
}

export function Devices({sessions, busy, perform, ask, setStatus, go, logout}) {
  const {rows, notices, error, refresh, currentId, acknowledge, api} = sessions;
  const other = rows?.filter(row => row.other).map(row => row.id) || [];
  function end(ids) {
    ask(ids.length === 1 ? 'Завершить другой сеанс?' : 'Завершить другие сеансы?',
      'На выбранных устройствах потребуется войти снова. Этот сеанс останется открытым.',
      async () => {
        try {
          const count = await endOtherSessions(api, currentId, ids);
          setStatus(count ? 'Выбранные сеансы завершены.' : 'Выбранные сеансы уже закрыты.');
        } finally { await refresh(); }
      });
  }
  return <>
    <div className="section-title"><span className="eyebrow">MANGO ID</span>
      <h1>Ваши устройства</h1>
      <p>Пока эта вкладка открыта, Mango ID проверяет входы каждую минуту. Отметки о знакомых сеансах сохраняются только в этой вкладке.</p>
    </div>
    <section className="card session-list">
      <div className="card-heading"><h2>Активные сеансы</h2>
        <button className="secondary" disabled={busy} onClick={() => perform(refresh)}>Обновить</button>
      </div>
      {error && <p className="alert error" role="alert">{error}</p>}
      {!rows && !error && <p role="status">Загрузка…</p>}
      {rows?.length === 0 && <p>Активных сеансов нет.</p>}
      {!!rows?.length && !other.length && !rows.every(r => r.current && rows.length === 1) &&
        <p role="alert">Не удалось определить текущий сеанс. Для безопасности обновите список.</p>}
      {notices.length > 0 && <div className="session-notice" role="alert">
        <p>Проверьте отмеченные входы. Незнакомый сеанс можно завершить отдельно.</p>
        <button className="secondary" onClick={() => go('account-security/signing-in')}>Защитить аккаунт</button>
      </div>}
      {rows?.map(({id, device, session, current, other: isOther}) => {
        const notice = notices.find(n => n.id === id);
        return <div className="device list-row" key={id}>
          <div className="grow">
            <h3>{device.browser || session.browser || 'Браузер'} · {device.os || 'Устройство'}</h3>
            {current && <span className="badge verified">Текущий сеанс</span>}
            {notice && <span className="badge pending">{notice.recent ? 'Новый вход' : 'Проверьте этот вход'}</span>}
            <p>Вход · {formatTime(session.started)}</p>
            <small>Последняя активность · {formatTime(session.lastAccess || device.lastAccess)}</small>
            <small>Приложения · {(session.clients || []).map(c => services.find(s => s.id === c.clientId)?.name || c.clientName || c.clientId).join(', ') || 'Mango ID'}</small>
            {(session.ipAddress || device.ipAddress) && <details><summary>Показать IP-адрес</summary>{session.ipAddress || device.ipAddress}</details>}
          </div>
          <div className="session-controls">
            {notice && <button className="secondary" disabled={busy || !!error} onClick={() => acknowledge(id)}>Это был я</button>}
            {isOther && <button className="secondary danger" disabled={busy || !!error} onClick={() => end([id])}>Завершить</button>}
            {current && <button className="secondary" disabled={busy} onClick={() => ask('Выйти из Mango ID?', 'Будет завершён текущий сеанс.', logout)}>Выйти здесь</button>}
          </div>
        </div>;
      })}
      {!!other.length && <button disabled={busy || !!error} className="secondary danger" onClick={() => end(other)}>Завершить все другие сеансы</button>}
    </section>
    <section className="card"><h2>Выйти на всех устройствах</h2>
      <p>Все сеансы, включая текущий, будут завершены. Подключённые приложения получат уведомление о выходе.</p>
      <button disabled={busy || !rows || !!error} className="secondary danger" onClick={() => ask('Завершить все сеансы?', 'Потребуется снова войти в аккаунт на каждом устройстве.', async () => {
        await api('sessions', {method: 'DELETE'}); await logout();
      })}>Завершить все сеансы</button>
    </section>
  </>;
}
