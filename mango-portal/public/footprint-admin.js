const root = document.getElementById('footprint-admin');
const {mount = '', csrf} = root.dataset;
const api = new URL(mount + '/api/footprint/admin', location.origin);
if (api.origin !== location.origin || api.pathname !== mount + '/api/footprint/admin') {
  throw new Error('Недопустимый путь панели');
}

const kinds = {login: 'Вход', failed: 'Неудачный вход', alert: 'Предупреждение'};
const services = {id: 'Mango ID', portal: 'Портал Mango', socialnet: 'SocialNet', messenger: 'Mango Messenger', cloudbox: 'CloudBox', antifraud: 'Mango Anti-Fraud'};
const grounds = {investigation: 'Проверка аномалии', support: 'Обращение в поддержку', incident: 'Разбор инцидента'};
const paths = {
  print: 'M3 10a9 9 0 0 1 17.7-.1M2.5 16c.5-1 .6-2 .6-3M5 19c1.5-2.1 1.3-4.1 1.3-7a5.7 5.7 0 0 1 11.4 0c0 3.7-.3 6.3-1.7 9M8.2 21C9.6 18.5 10 15 10 12a2 2 0 0 1 4 0v1m-.3 3c-.2 2-.7 4.1-1.5 6M21 13a19 19 0 0 1-.6 4',
  back: 'M19 12H5m6-6-6 6 6 6',
  refresh: 'M20 4v6h-6M4 20v-6h6M20 10a8 8 0 0 0-14-3m-2 7a8 8 0 0 0 14 3',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
  activity: 'M2 12h5l3-8 4 16 3-8h5',
  history: 'M3 4v5h5M3 9a9 9 0 1 1 0 6m9-8v5l3 2',
  search: 'M17 17l4 4M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0',
  login: 'M14 4h6v16h-6M4 12h12m-5-5 5 5-5 5',
  failed: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-6 4 4 4m0-4-4 4',
  alert: 'M12 2 3 6v5q0 6 9 11 9-5 9-11V6zM12 8v4m0 3v.3',
  next: 'm9 5 7 7-7 7',
  prev: 'm15 5-7 7 7 7',
  close: 'M6 6l12 12M18 6 6 18',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  seen: 'M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0m5 0 3 3 5-6'
};
function el(tag, className = '', ...children) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}
function button(label, className, action, ...content) {
  const b = el('button', className, ...content);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.addEventListener('click', action);
  return b;
}
const label = (names, key) => Object.hasOwn(names, key) ? names[key] : 'Другое';
const dateFormat = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short', hour:'2-digit', minute:'2-digit'});
const timeFormat = new Intl.DateTimeFormat('ru-RU', {hour:'2-digit', minute:'2-digit', second:'2-digit'});
function time(ms, format = dateFormat) {
  if (!Number.isFinite(ms) || !Number.isFinite(new Date(ms).getTime())) return '—';
  const t = el('time', '', format.format(ms));
  t.dateTime = new Date(ms).toISOString();
  t.title = new Date(ms).toLocaleString('ru-RU');
  return t;
}

const back = el('a', 'fp-back', icon('back'), 'К обзору');
back.href = mount + '/';
const updated = el('span', 'fp-updated');
const refresh = button('Обновить данные', 'fp-refresh', load, icon('refresh'), 'Обновить');
const header = el('div', 'fp-header', back, updated, refresh);
const intro = el('div', 'fp-intro', icon('print'), el('h1', '', 'Цифровой след'),
  el('p', '', 'Здесь видны сигналы безопасности только тех пользователей, которые включили цифровой след.'));
const status = el('div','fp-status');
status.setAttribute('role','status');

let alerts = [], audit = [], current = 'alerts', page = 0, highOnly = false;
let auditVersion = null;
const pageSize = 10;
const signalsTab = button('Сигналы', 'fp-tab', () => switchView('alerts'), icon('activity'), 'Сигналы');
const auditTab = button('Журнал доступа', 'fp-tab', () => switchView('audit'), icon('history'), 'Журнал доступа');
const scope = el('span','fp-scope');
const tabs = el('div', 'fp-tabs', signalsTab, auditTab, scope);
tabs.setAttribute('role','group');
tabs.setAttribute('aria-label','Раздел панели');
const search = el('input');
search.type = 'search';
search.placeholder = 'Поиск по псевдониму';
search.setAttribute('aria-label', search.placeholder);
search.autocomplete = 'off';
search.spellcheck = false;
search.maxLength = 80;
const type = el('select');
type.setAttribute('aria-label','Тип сигнала');
for (const [key, title] of Object.entries({'':'Все типы', ...kinds})) type.add(new Option(title,key));
const highCount = el('span', 'fp-count');
const high = button('Только высокий риск', 'fp-filter', () => {
  highOnly = !highOnly;
  resetPage();
}, el('span','fp-dot'), 'Высокий риск', highCount);
high.title = 'Высокий риск — от 70 баллов из 100';
const reset = button('Сбросить фильтры','fp-link', () => {
  search.value = type.value = '';
  highOnly = false;
  resetPage();
  search.focus();
}, 'Сбросить');
const filters = el('div','fp-filters', el('label', 'fp-search', icon('search'), search), type, high, reset);
const lastClear = el('p','fp-last-clear');
lastClear.setAttribute('role','status');
const clearAudit = button('Очистить журнал','fp-clear-audit',openClear,icon('trash'),'Очистить журнал');
const auditTools = el('div','fp-audit-tools',el('div','fp-audit-heading',
  el('h2','','Журнал действий сотрудников'),
  el('p','','Просмотры списка сигналов и подробностей каждого сигнала.'),lastClear),clearAudit);
search.addEventListener('input',resetPage);
type.addEventListener('change',resetPage);
const body = el('div','fp-table');
const results = el('span', 'fp-results');
results.setAttribute('aria-live','polite');
const prev = button('Предыдущая страница','fp-small', () => changePage(-1), icon('prev'));
const next = button('Следующая страница','fp-small', () => changePage(1), icon('next'));
const pager = el('div','fp-pager', prev, next);
const panel = el('div','fp-panel', tabs, filters, auditTools, body, el('div','fp-footer',results,pager));
const privacy = el('p','fp-privacy',icon('lock'),'Содержимое, IP-адреса и геолокация скрыты. Время указано в вашем часовом поясе.');
const modal = el('dialog','fp-dialog');
modal.setAttribute('aria-labelledby', 'fp-review-title');
root.replaceChildren(header, intro, status, panel, privacy, modal);

function setAudit(data) {
  audit = data.audit;
  auditVersion = typeof data.auditVersion === 'string' && /^[a-f0-9]{32}$/.test(data.auditVersion)
    ? data.auditVersion : null;
  clearAudit.disabled = !auditVersion;
  clearAudit.hidden = !csrf || !auditVersion || !audit.length;
  const receipt = data.lastClear;
  lastClear.replaceChildren();
  if (receipt && typeof receipt.actor === 'string' && Number.isFinite(receipt.at) &&
      Number.isInteger(receipt.count) && receipt.count > 0) {
    lastClear.append('Последняя очистка · ',time(receipt.at),' · администратор ',
      el('code','',receipt.actor),' · удалено записей — ',String(receipt.count));
  }
}
function switchView(view) {
  if (view === current) return;
  current = view;
  resetPage();
}
function resetPage() {
  page = 0;
  render();
}
function changePage(step) {
  page += step;
  render();
  const heading = body.querySelector('table');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus({preventScroll:true});
    heading.scrollIntoView({block:'start'});
  }
}
function risk(value) {
  const high = value >= 70;
  return el('span', 'fp-risk ' + (high ? 'fp-high' : 'fp-medium'), el('b','',String(value)), high ? 'Высокий' : 'Средний');
}
function signal(row) {
  const kind = Object.hasOwn(kinds,row.kind) ? row.kind : 'alert';
  const text = el('span','',label(kinds,row.kind));
  if (row.ack) text.append(el('small','fp-seen',icon('seen'),'Владелец ознакомился'));
  return el('div','fp-event',el('span','fp-symbol fp-' + kind,icon(kind)),text);
}
function reviewButton(row) {
  return button('Проверить сигнал · ' + row.account, 'fp-link fp-review', () => openReview(row), 'Проверить', icon('next'));
}
function createTable(headings, rows) {
  const table = el('table');
  table.setAttribute('aria-label',current === 'alerts' ? 'Сигналы' : 'Журнал доступа');
  const title = el('tr');
  for (const h of headings) {
    const th = el('th','',h);
    th.scope = 'col';
    if (!h) th.setAttribute('aria-label', 'Действия');
    title.append(th);
  }
  const list = el('tbody');
  for (const cells of rows) {
    const tr = el('tr');
    cells.forEach((value, i) => {
      const td = el('td', '', value);
      td.dataset.title = headings[i];
      tr.append(td);
    });
    list.append(tr);
  }
  table.append(el('thead','',title),list);
  return table;
}
function render() {
  const isSignals = current === 'alerts';
  const query = search.value.trim().toLowerCase();
  const matching = alerts.filter(row =>
    (!type.value || type.value === row.kind) && row.account.toLowerCase().includes(query));
  const highRisk = matching.filter(row => row.risk >= 70);
  const selected = isSignals ? (highOnly ? highRisk : matching) : audit;
  signalsTab.setAttribute('aria-pressed', String(isSignals));
  auditTab.setAttribute('aria-pressed', String(!isSignals));
  scope.textContent = isSignals ? 'До 100 последних сигналов' : 'До 250 обращений за 90 дней';
  panel.classList.toggle('fp-audit', !isSignals);
  filters.hidden = !isSignals;
  auditTools.hidden = isSignals;
  highCount.textContent = String(highRisk.length);
  high.setAttribute('aria-pressed', String(highOnly));
  reset.hidden = !(type.value || highOnly || query);
  page = Math.max(0, Math.min(page, Math.ceil(selected.length / pageSize) - 1));
  const start = page * pageSize;
  const items = selected.slice(start, start + pageSize);
  results.textContent = items.length ? (start+1) + '–' + (start+items.length) + ' из ' + selected.length : 'Нет записей';
  pager.hidden = selected.length <= pageSize;
  prev.disabled = page === 0;
  next.disabled = start + items.length >= selected.length;
  if (!items.length) {
    body.replaceChildren(el('div','fp-empty',icon(!isSignals?'history':alerts.length?'search':'activity'),
      el('strong','',!isSignals?'Журнал пока пуст':alerts.length?'Нет совпадений':'Сигналов пока нет'),
      el('p','',!isSignals?'Здесь появятся сведения о просмотрах.':alerts.length?'Измените условия поиска или сбросьте фильтры.':'Новые сигналы появятся после обновления.')));
  } else if (isSignals) {
    body.replaceChildren(createTable(['Сигнал','Аккаунт','Сервис','Риск из 100','Время',''],items.map(row =>
      [signal(row), el('code','',row.account), label(services,row.service), risk(row.risk), time(row.at), reviewButton(row)])));
  } else {
    body.replaceChildren(createTable(['Действие','Администратор','Аккаунт','Основание','Время'],items.map(row => [
      row.action === 'review' ? 'Просмотр деталей' : 'Просмотр списка',
      el('code','',row.actor), row.account ? el('code','',row.account) : '—',
      row.reason ? label(grounds,row.reason) : '—',time(row.at)
    ])));
  }
}

let listRequest, reviewRequest, clearRequest;
async function request(signal, path = '', payload) {
  if (payload && !csrf) throw new Error('access');
  const response = await fetch(api.pathname + path, {
    method:payload ? 'POST' : 'GET',
    cache:'no-store', credentials:'same-origin', redirect:'error', referrerPolicy:'no-referrer', signal,
    headers:payload ? {'Content-Type':'application/json','X-CSRF-Token':csrf} : {},
    body:payload ? JSON.stringify(payload) : undefined
  });
  if ([401,403].includes(response.status)) throw new Error('access');
  if (response.status === 429) throw new Error('limit');
  if (response.status === 409) throw new Error('stale');
  if (response.status === 404 && payload) throw new Error('gone');
  if (!response.ok) throw new Error('unavailable');
  return response.json();
}
function errorMessage(error) {
  if (error.message === 'access') return 'Доступ закрыт. Обновите страницу и проверьте права доступа.';
  if (error.message === 'limit') return 'Слишком много запросов. Повторите через минуту.';
  if (error.message === 'gone') return 'Сигнал больше недоступен. Обновите список.';
  return 'Не удалось получить данные. Повторите попытку позже.';
}
function clearList() {
  alerts = [];
  setAudit({audit:[]});
  panel.hidden = true;
  body.replaceChildren();
  updated.replaceChildren();
  results.replaceChildren();
  highCount.replaceChildren();
}
async function load() {
  listRequest?.abort();
  const controller = listRequest = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  clearList();
  refresh.disabled = true;
  status.textContent = 'Загружаем данные…';
  try {
    const data = await request(controller.signal);
    if (listRequest !== controller) return;
    if (!Array.isArray(data.alerts) || !Array.isArray(data.audit)) throw new Error('invalid');
    alerts = data.alerts.slice(0,100);
    setAudit(data);
    render();
    updated.replaceChildren('Обновлено в ',time(data.now,timeFormat));
    status.textContent = '';
    panel.hidden = false;
  } catch (error) {
    if (listRequest !== controller) return;
    clearList();
    status.textContent = errorMessage(error);
  } finally {
    clearTimeout(timeout);
    if (listRequest === controller) refresh.disabled = false;
  }
}

function closeReview() {
  if (clearRequest) return;
  reviewRequest?.abort();
  reviewRequest = null;
  if (modal.open) modal.close();
  modal.replaceChildren();
}
modal.addEventListener('cancel', event => {
  event.preventDefault();
  closeReview();
});
function dialogHeader(title) {
  const h2 = el('h2','',title);
  h2.id = 'fp-review-title';
  return el('div','fp-dialog-header',h2,button('Закрыть','fp-small',closeReview,icon('close')));
}
function openClear() {
  if (current !== 'audit' || !auditVersion || !audit.length || modal.open) return;
  const version = auditVersion;
  const cancel = button('Отмена','fp-cancel-clear',closeReview,'Отмена');
  const confirm = button('Удалить записи','fp-confirm-clear',submitClear,'Удалить записи');
  const notice = el('p','fp-error');
  notice.setAttribute('role','alert');
  modal.replaceChildren(dialogHeader('Очистить журнал?'),
    el('p','fp-clear-summary','Записей на всех страницах — ',el('strong','',String(audit.length)),
      '. Удаление необратимо. Сигналы и личная история пользователей сохранятся.'),
    el('p','fp-hint',icon('lock'),'В отметке о последней очистке останутся ваш псевдоним, время и число удалённых записей.'),
    notice,el('div','fp-actions',cancel,confirm));
  modal.showModal();
  cancel.focus();

  async function submitClear() {
    if (clearRequest || version !== auditVersion || !modal.open) return;
    const controller = clearRequest = new AbortController();
    const timeout = setTimeout(() => controller.abort(),15000);
    const close = modal.querySelector('.fp-dialog-header button');
    cancel.disabled = close.disabled = confirm.disabled = true;
    confirm.textContent = 'Удаляем…';
    try {
      const data = await request(controller.signal,'/audit/clear',{confirm:true,version});
      if (clearRequest !== controller) return;
      if (!Array.isArray(data.audit) || data.audit.length || !data.lastClear) throw new Error('invalid');
      clearRequest = null;
      closeReview();
      setAudit(data);
      resetPage();
      updated.replaceChildren('Обновлено в ',time(data.now,timeFormat));
      auditTab.focus({preventScroll:true});
    } catch (error) {
      if (clearRequest !== controller) return;
      clearRequest = null;
      if (error.message === 'access') {
        closeReview();
        clearList();
        status.textContent = errorMessage(error);
        return;
      }
      // A timeout may have happened after the server committed. Require a new snapshot.
      auditVersion = null;
      clearAudit.disabled = true;
      close.disabled = cancel.disabled = false;
      cancel.textContent = 'Закрыть';
      cancel.setAttribute('aria-label','Закрыть окно');
      confirm.hidden = true;
      notice.textContent = error.message === 'stale'
        ? 'Журнал изменился. Обновите данные и проверьте записи перед повторным подтверждением.'
        : error.message === 'limit' ? errorMessage(error)
        : 'Не удалось подтвердить очистку. Обновите данные и проверьте журнал.';
      cancel.focus();
    } finally {
      clearTimeout(timeout);
    }
  }
}
function details(row) {
  const fields = el('dl');
  for (const [key, val] of [
    ['Аккаунт',el('code','',row.account)], ['Сервис',label(services,row.service)],
    ['Устройство',row.device || '—'], ['Время',time(row.at)],
    ['Риск',risk(row.risk)], ['Ознакомление',row.ack ? 'Владелец ознакомился' : 'Пока нет отметки']
  ]) fields.append(el('dt','',key),el('dd','',val));
  const close = button('Готово','fp-primary', closeReview,'Готово');
  const reasons = row.reasons.length ? el('ul','',...row.reasons.map(r => el('li','',r))) : el('p','','Причины не указаны.');
  modal.replaceChildren(dialogHeader(label(kinds,row.kind)),fields,el('h3','','Причины сигнала'),reasons,
    el('div','fp-actions',close));
  close.focus({preventScroll:true});
  modal.scrollTop = 0;
}
function openReview(row) {
  const form = el('form');
  form.autocomplete = 'off';
  const choices = el('fieldset','',el('legend','','Основание для просмотра'));
  const submit = el('button','fp-primary','Открыть детали');
  submit.type = 'submit';
  submit.disabled = true;
  for (const [key, value] of Object.entries(grounds)) {
    const radio = el('input');
    radio.type = 'radio';
    radio.name = 'reason';
    radio.value = key;
    radio.required = true;
    choices.append(el('label','',radio,value));
  }
  choices.addEventListener('change', () => { submit.disabled = !form.elements.reason.value; });
  const notice = el('p','fp-error');
  notice.setAttribute('role','alert');
  form.append(dialogHeader('Проверка сигнала'),el('p','fp-subtitle',label(kinds,row.kind),' · ',el('code','',row.account)),
    choices, el('p','fp-hint',icon('lock'),'Основание и ваш псевдоним попадут в журнал доступа. Записи хранятся до 90 дней.'),
    notice, el('div','fp-actions',button('Отмена','',closeReview,'Отмена'),submit));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const reason = form.elements.reason.value;
    if (!Object.hasOwn(grounds, reason) || reviewRequest) return;
    const controller = reviewRequest = new AbortController();
    const timeout = setTimeout(() => controller.abort(),15000);
    choices.disabled = submit.disabled = true;
    submit.textContent = 'Загрузка…';
    notice.textContent = '';
    try {
      const data = await request(controller.signal,'/review',{id:row.id,reason});
      if (reviewRequest !== controller) return;
      if (data.alert?.id !== row.id || data.alert?.account !== row.account ||
          !Array.isArray(data.alert?.reasons) || !Array.isArray(data.audit)) throw new Error('invalid');
      setAudit(data);
      details(data.alert);
    } catch (error) {
      if (reviewRequest !== controller) return;
      if (error.message === 'access') {
        closeReview();
        clearList();
        status.textContent = errorMessage(error);
      } else {
        notice.textContent = errorMessage(error);
        choices.disabled = submit.disabled = false;
        submit.textContent = 'Открыть детали';
      }
    } finally {
      clearTimeout(timeout);
      if (reviewRequest === controller) reviewRequest = null;
    }
  });
  modal.replaceChildren(form);
  modal.showModal();
}

window.addEventListener('pagehide', () => {
  listRequest?.abort();
  listRequest = null;
  clearRequest?.abort();
  clearRequest = null;
  closeReview();
  clearList();
  search.value = '';
});
window.addEventListener('pageshow', e => { if (e.persisted) load(); });
load();
