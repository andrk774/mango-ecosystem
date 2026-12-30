// Only this account's server response is displayed. The theme is the only local preference.
const root = document.getElementById('footprint');
const csrf = root.dataset.csrf;
const api = (root.dataset.mount || '')+'/api/footprint';
const services = {id:'Mango ID', portal:'Портал Mango', socialnet:'SocialNet', messenger:'Mango Messenger', cloudbox:'CloudBox', antifraud:'Mango Anti-Fraud', bank:'Mango Bank', workspace:'Mango Workspace'};
const kinds = {start:'История включена', login:'Вход в аккаунт', failed:'Неудачный вход', logout:'Выход из аккаунта', launch:'Открытие сервиса', alert:'Сигнал безопасности',
  profile:'Изменён профиль',email:'Изменена почта',email_verified:'Почта подтверждена',
  password:'Изменён пароль',credential:'Обновлён способ входа',credential_removed:'Удалён способ входа',
  permission:'Разрешён доступ',permission_updated:'Изменены разрешения',permission_revoked:'Доступ отозван',
  security:'Вход заблокирован'};
const views = {overview:'Обзор', history:'Хронология', devices:'Устройства', transfers:'Перед переводом', antifraud:'Защита', settings:'Настройки'};
const icons = {
  bank:'M3 9 12 3l9 6H3Zm2 3v6m7-6v6m7-6v6M3 21h18',
  workspace:'M3 7h18v13H3zM9 7V4h6v3m-12 6h18',
  back:'M20 12H4m6-6-6 6 6 6', next:'M4 12h16m-6-6 6 6-6 6',
  sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon:'M20.7 14A9 9 0 0 1 10 3.3a8.3 8.3 0 0 0 10.7 10.7Z',
  refresh:'M20 4v6h-6M4 20v-6h6M4 10a8 8 0 0 1 15-2l1 2M4 14l1 2a8 8 0 0 0 15-2',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  history:'M3 5v5h5M3 10a9 9 0 1 1 1 7m8-10v5l3 2',
  devices:'M13 17H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2M6 21h6m-2 0v-4M15 10h7v11h-7z',
  settings:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  check:'m4 12 5 5L20 6', lock:'M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2M8 10V7a4 4 0 1 1 8 0v3m-4 5v2',
  id:'M3 5h18v14H3zM8.5 12a2 2 0 1 1 0-4 2 2 0 0 1 0 4M5.5 16a3 3 0 0 1 6 0m3-6H18m-3.5 4H17',
  portal:'M3 4h18v16H3ZM3 9h18M7 6.5h.1m3 0h.1', messenger:'M4 16a9 8 0 1 1 4 3l-5 2zm4-6h8m-8 4h5',
  cloudbox:'M7 19a5 5 0 1 1-.7-10 6 6 0 0 1 11.7 1 4.5 4.5 0 0 1-.5 9Z',
  socialnet:'M11 8a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M2 20a5.5 5.5 0 0 1 11 0m2-15a3.5 3.5 0 0 1 0 7m1 3a5.5 5.5 0 0 1 6 5',
  transfers:'M3 7h17l-4-4m5 14H4l4 4',
  antifraud:'M12 2 4 5v6q0 7 8 11 8-4 8-11V5Zm-4 10 3 3 5-6',
  alert:'M12 9v4m0 3v.5M10.3 4.5a2 2 0 0 1 3.4 0l8.1 13.8A1.8 1.8 0 0 1 20.2 21H3.8a1.8 1.8 0 0 1-1.6-2.7Z',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7',
  pin:'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  chart:'M4 20v-6m5 6V4m6 16V9m5 11V6', close:'M5 5l14 14M19 5 5 19', bell:'M5 11a7 7 0 1 1 14 0v3l2 3H3l2-3Zm5 9a2.5 2.5 0 0 0 4 0'
};
function element(tag, attrs, children, svg = false) {
  const node = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (typeof value === 'function') node.addEventListener(key, value);
    else if (value !== false && value != null) node.setAttribute(key, String(value));
  }
  for (const child of children.flat(Infinity)) if (child != null && child !== false) node.append(child instanceof Node ? child : String(child));
  return node;
}
const h = (tag, attrs, ...children) => element(tag, attrs, children);
const s = (tag, attrs, ...children) => element(tag, attrs, children, true);
const box = (cls, ...children) => h('div', {class:cls}, ...children);
const note = text => h('p', {class:'muted'}, text);
const ico = name => s('svg', {viewBox:'0 0 24 24', class:'ico', 'aria-hidden':'true'}, s('path', {d:icons[name]}));
const button = (label, icon, click, cls = 'soft') => h('button', {type:'button', class:cls, click}, icon && ico(icon), label);
const count = n => Number(n).toLocaleString('ru-RU');
const dateText = (at, options = {day:'numeric',month:'long'}) => new Date(at).toLocaleDateString('ru-RU', options);
const timeText = at => new Date(at).toLocaleTimeString('ru-RU', {hour:'2-digit', minute:'2-digit'});
const plural = (n, forms) => forms[{one:0,few:1,many:2}[new Intl.PluralRules('ru').select(n)] ?? 2];
const warning = event => event.risk >= 40 && !event.ack;
const currentView = () => Object.hasOwn(views, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
function navLink(view, label, cls = '') {
  return h('a', {href:'#'+view, class:cls, click:()=>{if (view==='history') onlyWarnings=false;}}, label, ico('next'));
}
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
let manualTheme;
try { manualTheme = localStorage.getItem('mango.footprint.theme'); } catch {}
function setTheme() {
  const dark = manualTheme ? manualTheme === 'dark' : systemTheme.matches;
  document.documentElement.dataset.mangoTheme = dark ? 'dark' : 'light';
  const button = document.getElementById('theme');
  if (button) {
    button.setAttribute('aria-label', dark ? 'Светлая тема' : 'Тёмная тема');
    button.title = button.getAttribute('aria-label');
    button.replaceChildren(ico(dark ? 'sun' : 'moon'));
  }
}
setTheme();
systemTheme.addEventListener('change', setTheme);
let data, busy = false, service = '', limit = 25, byHour = false, onlyWarnings = false;
const flash = h('div', {role:'status', class:'flash', hidden:true});
const pane = box('fp-page');
root.replaceChildren(pane, flash);
let flashTimer;
function notify(message, error = false) {
  clearTimeout(flashTimer);
  flash.textContent = message;
  flash.classList.toggle('error', error);
  flash.hidden = false;
  flashTimer = setTimeout(() => {flash.hidden = true;}, error ? 7500 : 3500);
}
async function request(action = '', body, success = '') {
  if (busy) return;
  busy = true;
  pane.inert = true;
  root.setAttribute('aria-busy','true');
  try {
    const response = await fetch(api+(action ? '/'+action : ''), {
      cache:'no-store', credentials:'same-origin', mode:'same-origin', redirect:'error',
      ...(action && action!=='export' && {method:'POST', headers:{'Content-Type':'application/json', 'X-CSRF-Token':csrf}, body:JSON.stringify(body)})
    });
    const result = await response.json().catch(() => null);
    if (response.status===401 || response.status===403) {
      data=null;
      pane.replaceChildren(header(),box('shell',box('panel blank',ico('lock'),
        h('h2',{},'Проверьте сеанс Mango ID'),note('Обновите страницу, чтобы продолжить.'),
        button('Обновить страницу','refresh',()=>location.reload(),'primary'))));
      return;
    }
    if (result?.error || !response.ok) {
      const error = new Error();
      error.userMessage = result?.error || 'Не удалось выполнить запрос. Проверьте вход в аккаунт и повторите попытку.';
      throw error;
    }
    if (!result?.settings || !Array.isArray(result.events)) throw new Error();
    signalsUnavailable=false;
    data = result;
    if (action==='export' && !screened && result.settings.enabled) downloadTrail(result,body,'mango-footprint');
    if (action === 'clear' || action === 'settings') { category='all'; service = ''; onlyWarnings = false; limit = 25; }
    if (action === 'settings' && !result.settings.enabled && location.hash) history.replaceState(null,'',location.pathname);
    render();
    if (success) notify(success);
  } catch (error) {
    const msg = error.userMessage || 'Не удалось связаться с Mango. Повторите попытку.';
    if (data) {signalsUnavailable=true;if(currentView()==='transfers')render();notify(msg, true);}
    else pane.replaceChildren(header(), box('shell', box('panel blank', ico('alert'), h('h2',{},'История недоступна'), note(msg), button('Повторить','refresh',()=>request(),'primary'))));
  } finally {
    pane.inert = false;
    root.removeAttribute('aria-busy');
    busy = false;
    setTheme();
  }
}
function header() {
  const theme = button('',null,()=>{
    manualTheme = document.documentElement.dataset.mangoTheme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('mango.footprint.theme', manualTheme); } catch {}
    setTheme();
  },'icon-btn');
  theme.id = 'theme';
  const refresh = button('', 'refresh', ()=>request('', null, 'Данные обновлены'), 'icon-btn');
  refresh.title = 'Обновить данные';
  refresh.setAttribute('aria-label',refresh.title);
  return h('header', {}, box('shell head-inner',
    h('a',{href:'/',class:'brand'},h('img',{src:'/favicon.svg',width:34,height:34,alt:''}), 'Mango'),
    h('a',{href:'/',class:'back'},ico('back'),'К сервисам'),
    box('tools',theme,refresh)
  ));
}

// Decorative illustration. No coordinates, dates or statistics are encoded here.
function seal() {
  const rings = Array.from({length:17}, (_,i)=>s('ellipse', {
    cx:180, cy:132, rx:72+i*5.6, ry:68+i*1.1, transform:'rotate('+(-42+i*5)+' 180 132)',
    fill:'none', stroke:'#bff7c8', 'stroke-width':1, opacity:.25+i*.018
  }));
  return s('svg',{viewBox:'0 0 360 264', class:'seal', 'aria-hidden':'true'},
    rings,
    s('path',{d:'M55 126Q110 42 227 82T306 141Q275 207 140 183T55 126',stroke:'#ffc659',fill:'none','stroke-width':1.5}),
    [[64,112,6],[289,162,5],[265,69,3],[108,203,4]].map(([cx,cy,r])=>s('circle',{cx,cy,r,fill:'#ffd56b'})),
    s('circle',{cx:180,cy:132,r:66,fill:'#143d34', stroke:'#7da994'}),
    s('path',{d:'M180 84Q197 98 219 99V129Q218 161 180 181Q142 161 141 129V99Q164 98 180 84Z',fill:'#fec654'}),
    s('path',{d:'M171 124V118a9 9 0 1 1 18 0v6M166 124h28v22h-28Z',stroke:'#143d34',fill:'none','stroke-width':4,'stroke-linejoin':'round'}),
    s('path',{d:'M180 133v4',stroke:'#143d34','stroke-width':4,'stroke-linecap':'round'}));
}
function setting(name, label, help, checked) {
  return h('label',{class:'switch'},box('copy',h('strong',{},label),note(help)),
    h('input',{type:'checkbox',role:'switch',name,checked}));
}
function permissionHistory() {
  const descriptions={
    profile:'Имя и фотография могут использоваться для отображения профиля.',
    email:'Адрес и признак подтверждения почты позволяют сопоставить аккаунт и связаться с вами.',
    phone:'Номер может использоваться для связи и подтверждения контакта.',
    address:'Почтовый адрес может быть передан для заполнения данных получателя.',
    offline_access:'Приложение может обновлять доступ, когда вы не пользуетесь им.'
  };
  const records=new Map();
  for(const e of [...data.events].sort((a,b)=>b.at-a.at)){
    if(!['permission','permission_updated','permission_revoked'].includes(e.kind))continue;
    if(!records.has(e.service))records.set(e.service,[]);
    records.get(e.service).push(e);
  }
  if(!records.size)return note('За период нет событий о разрешениях.');
  const list=h('div',{'aria-live':'polite',id:'permission-matches'});
  const filter=h('select',{id:'permission-category',change:draw},
    h('option',{value:''},'Все категории'),Object.entries(scopes).map(([k,v])=>h('option',{value:k},v)));
  const fields=e=>Object.keys(scopes).filter(k=>e.scopes?.includes(k));
  const date=e=>dateText(e.at,{year:'numeric',month:'long',day:'numeric'})+' в '+timeText(e.at);
  function draw(){
    const cards=[];
    for(const [key,events] of records){
      const seen=new Set(events.flatMap(fields));
      if(filter.value&&!seen.has(filter.value))continue;
      const last=events[0], revoked=last.kind==='permission_revoked';
      const known=fields(last), remaining=[...seen].filter(k=>!known.includes(k));
      const labels=keys=>keys.map(k=>scopes[k]).join(', ');
      cards.push(h('details',{class:'permission-card'},h('summary',{},
        h('strong',{},services[key]||'Приложение'),note(kinds[last.kind]+' · '+date(last))),
        known.length?note('В последнем событии — '+labels(known)):!revoked&&note('Состав последнего разрешения неизвестен.'),
        !!remaining.length&&note('В более ранних событиях — '+labels(remaining)+'. Приложение могло сохранить эти сведения.'),
        revoked&&!seen.size&&note('За этот период нет сведений о составе прежнего доступа.'),
        [...seen].map(k=>box('retention-row',box('side',h('strong',{},scopes[k]),note(descriptions[k])))),
        h('h4',{},'История согласий'),
        h('ol',{},events.map(e=>h('li',{},date(e)+' · '+kinds[e.kind]+
          (e.kind==='permission_revoked'?'':' · '+(labels(fields(e))||'Категории не указаны')))))));
    }
    list.replaceChildren(note('Приложений в истории — '+cards.length),...cards);
  }
  draw();
  return box('permission-view',note('Фильтр охватывает все сохранённые события, включая отозванные разрешения. Состав текущего доступа проверяйте в Mango ID.'),
    h('label',{for:'permission-category'},'Категория данных'),filter,list,
    note('Пояснения описывают возможности разрешений. Фактическое получение и использование данных проверить здесь нельзя.'),
    h('h4',{},'Перед отключением'),
    note('При отзыве согласия для следующего входа может понадобиться повторное разрешение. Уже сохранённые сведения останутся в приложении. Для завершения работы на устройстве отдельно проверьте сеансы.'),
    root.dataset.devices?.endsWith('/account/account-security/device-activity')&&
      h('a',{class:'soft',rel:'noreferrer',href:root.dataset.devices.replace(/account-security\/device-activity$/,'applications')},'Открыть приложения Mango ID',ico('next')));
}
function privacyOverview() {
  const expiry=new Map();
  for(const e of [...data.events].sort((a,b)=>b.at-a.at)){
    const k=kinds[e.kind]||'Другие события';
    const at=e.at+data.settings.days*86400000;
    const v=expiry.get(k)||{n:0,soon:0,at};
    v.n++;v.soon+=Number(at<=data.now+86400000);v.at=Math.min(v.at,at);expiry.set(k,v);
  }
  const regions=data.events.filter(e=>e.region).length;
  const line=(name,text,action)=>box('retention-row',box('side',h('strong',{},name),note(text)),action);
  const due=[...expiry].filter(([,v])=>v.soon>0);
  const erase=(key,what)=>button('Убрать','trash',()=>confirmation('Убрать '+what+'?',
    'История переходов и настройки сохранятся. Если сбор включён, новые действия снова появятся в статистике.',
    'Подтвердить',()=>request('privacy-clear',{category:key,confirm:true},'Данные убраны')));
  return h('section',{class:'panel privacy-inspect'},h('h2',{},'Что хранится в истории'),
    note('Показаны категории и сроки. Значения полей скрыты.'),h('h3',{},'Ближайшая очистка'),
    note(due.length?'В течение суток исчезнут записи по категориям «'+due.map(([name,v])=>name+' · '+v.soon).join('», «')+'».':'На ближайшие сутки плановой очистки нет.'),
    [...expiry].sort(([,a],[,b])=>a.at-b.at).map(([name,v])=>line(name+' · '+v.n,
      'Первая запись истечёт '+dateText(v.at)+' в '+timeText(v.at))),
    h('h3',{},'Отметки и интересы'),
    line('Отметки на карте · '+regions,'Исходные события сохраняются.',regions>0&&erase('region','все отметки на карте')),
    (data.topics||[]).map(t=>line(t.label+' · '+t.count,'Данные для анализа интересов.',t.id&&erase(t.id,'интерес «'+t.label+'»'))),
    !data.topics?.length&&note('Нет сохранённых интересов.'),
    h('h3',{},'Выданные разрешения'),permissionHistory());
}
function privacyReview() {
  const previous=data.review;
  const when=at=>dateText(at,{day:'numeric',month:'long',year:'numeric'});
  const list=[['sessions','Проверил активные сеансы'],['sharing','Проверил доступ приложений'],['history','Проверил историю и срок хранения']];
  const checks=list.map(([name,text])=>h('label',{},h('input',{type:'checkbox',name,required:true}),' '+text));
  const days=h('select',{'aria-label':'Повторная проверка'},[7,30,90].map(n=>h('option',{value:n,selected:n===30},'Через '+n+' дней')));
  return h('form',{class:'panel privacy-inspect',submit:e=>{
    e.preventDefault();
    const fields=new FormData(e.currentTarget);
    request('privacy-review',{days:Number(days.value),checked:Object.fromEntries(list.map(([k])=>[k,fields.has(k)]))},'Дата проверки сохранена');
  }},h('h2',{},'Проверка приватности'),
  previous&&note('Последняя проверка '+when(previous.at)+'. Следующая — '+when(previous.next)+'.'),
  root.dataset.devices&&h('a',{class:'text-link',href:root.dataset.devices,rel:'noreferrer',target:'_blank'},'Открыть сеансы Mango ID ↗'),
  root.dataset.devices&&h('a',{class:'text-link',href:root.dataset.devices.replace(/account-security\/device-activity$/,'applications'),rel:'noreferrer',target:'_blank'},'Открыть приложения Mango ID ↗'),
  checks,note('Напоминание появится в обзоре. При очистке всей истории дата сбросится.'),days,
  h('button',{type:'submit',class:'primary'},'Отметить проверку'));
}
function previewImpact(form,initial,days,duration) {
  const preview=h('p',{class:'muted',role:'status'});
  function update(){
    const flags=new FormData(form);
    const selected=Number(duration.value);
    const impact=data.events.filter(e=>e.at<=data.now-selected*86400000);
    const groups=[...new Set(impact.map(e=>kinds[e.kind]||'События'))];
    preview.textContent=initial||flags.has('enabled')?[
      'Владелец видит историю. Сотрудникам с доступом видны предупреждения под псевдонимом.',
      !data.settings.location&&flags.has('location')?'Станет доступно ручное добавление примерного региона.':'',
      !data.settings.interests&&flags.has('interests')?'Новые переходы начнут учитываться в интересах.':'',
      selected<days&&impact.length?'Будет удалено записей — '+impact.length+' ('+groups.join(', ')+').':''
    ].filter(Boolean).join(' '):'Вся личная история и дата проверки будут удалены.';
  }
  form.insertBefore(preview,form.querySelector('.save'));
  form.addEventListener('change',update);update();
}
function alertSummary(events) {
  const groups=new Map();
  for(const e of events.filter(warning)){
    const key=JSON.stringify([e.service,e.kind,e.reasons||[]]);
    const row=groups.get(key)||{last:e.at,n:0,label:(services[e.service]||'Mango')+' · '+(e.reasons?.[0]||kinds[e.kind]||'Сигнал')};
    row.n++;row.last=Math.max(row.last,e.at);groups.set(key,row);
  }
  const repeated=[...groups.values()].filter(g=>g.n>1).sort((a,b)=>b.last-a.last);
  return repeated.length?section('Повторные предупреждения',repeated.map(g=>box('retention-row',h('strong',{},g.label),
    note('Всего '+g.n+' · Последнее '+dateText(g.last)+' в '+timeText(g.last))))):null;
}

function settings(initial = false) {
  const {enabled, interests, location, days} = data.settings;
  const duration = h('select',{name:'days',id:'retention'},[7,30,90].map(n=>h('option',{value:n,selected:days===n},n+' дней')));
  const form = h('form',{class:'panel preferences',submit:event=>{
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const active = initial || fields.has('enabled');
    const next = {
      enabled:active, days:Number(fields.get('days')),
      location:active && fields.has('location'), interests:active && fields.has('interests')
    };
    const save = () => request('settings',next,initial ? 'История включена' : 'Настройки сохранены');
    const lost = [];
    if (location && !next.location) lost.push('все точки карты');
    if (interests && !next.interests && data.topics?.length) lost.push('результаты анализа интересов');
    if (days > next.days) lost.push('события старше '+next.days+' дней');
    if (enabled && !active) confirmation('Выключить историю?', 'Вся личная история будет удалена. Отдельные журналы безопасности сохранятся. Отменить удаление нельзя.', 'Выключить и удалить',save);
    else if (lost.length) confirmation('Изменить настройки?', 'Будут удалены '+lost.join(' и ')+'. Отменить удаление нельзя.', 'Сохранить изменения',save);
    else save();
  }},
  h('h2',{},initial ? 'Что сохранять' : 'Хранение данных'),
  !initial && setting('enabled','История действий','Входы, выходы и переходы между сервисами. При выключении вся история удаляется.',enabled),
  h('label',{class:'switch',for:'retention'},h('strong',{},'Срок хранения'),duration),
  setting('interests','Анализ интересов','Категории по числу переходов в сервисы после включения анализа.',interests),
  setting('location','Приблизительный регион','Добавление на карту вручную для каждого входа. Отключение удалит все точки.',location),
  h('button',{class:'primary save',type:'submit'},initial ? 'Включить историю' : 'Сохранить настройки',ico(initial ? 'next':'check')));
  const switcher = form.elements.enabled;
  if (switcher) {
    const sync = () => {
      form.elements.location.disabled = !switcher.checked;
      form.elements.interests.disabled = !switcher.checked;
    };
    switcher.addEventListener('change',sync);
    sync();
  }
  previewImpact(form,initial,days,duration);
  return box('settings-grid'+(initial?' welcome':''),
    initial ? box('intro',seal(),box('intro-text',h('h2',{},'История под вашим контролем'),
      h('p',{},'Смотрите, когда вы входили в аккаунт и какие сервисы открывали. Здесь же появятся предупреждения о необычных входах.'),
      h('p',{},'История начнётся после включения. Администраторы видят только предупреждения под псевдонимом.'))):form,
    initial ? form : box('side',privacyReview(),privacyOverview(),
      box('panel',h('h2',{},'Копия ваших данных'),note('ZIP содержит JSON и таблицу CSV. Файлы содержат личные данные и не защищены паролем.'),
        box('actions trail-files',download(),...['csv','zip'].map(format=>
          button(format.toUpperCase(),'download',()=>request('export',format))))),
      box('panel',h('h2',{},'Очистить историю'),note('Настройки и отдельные журналы безопасности сохранятся. Восстановить удалённую историю нельзя.'),
        button('Очистить историю','trash',confirmClear,'danger'))));
}
const download = () => h('a',{class:'soft export',href:api+'/export',download:'mango-footprint.json'},ico('download'),'Скачать JSON');
function confirmClear() {
  confirmation('Очистить всю историю?', 'Удалятся события всех сервисов, в том числе скрытые фильтром. Настройки и отдельные журналы безопасности сохранятся. Отменить действие нельзя.', 'Удалить историю', ()=>request('clear',{confirm:true},'История очищена'));
}
function confirmation(title, message, action, onConfirm) {
  const dialog = h('dialog',{'aria-labelledby':'clear-title'},
    h('h2',{id:'clear-title'},title), note(message),
    box('actions',button('Отмена',null,()=>dialog.close()),button(action,'trash',()=>{
      dialog.close();onConfirm();
    },'danger solid')));
  root.append(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.showModal();
}
function empty(title, desc, icon='history') {
  return box('blank',ico(icon),h('h3',{},title),note(desc));
}
function section(title, ...children) {
  return h('section',{class:'panel'},h('h2',{},title), ...children);
}
function filters() {
  return h('select',{'aria-label':'Фильтр по сервису',change:e=>{service=e.target.value;limit=25;render();}},
    h('option',{value:''},'Все сервисы'),
    Object.entries(services).map(([id,name])=>h('option',{value:id,selected:id===service},name)));
}
function socialTrail() {
  return h('a',{class:'trail-social',href:'https://social.mangoecosystem.ru/settings?tab=footprint',rel:'noreferrer'},
    ico('socialnet'),box('copy',h('strong',{},'Активность в SocialNet'),
      note('Просмотры, музыка и рекомендации хранятся отдельно в вашем браузере.')),ico('next'));
}

function accessLog() {
  const reasons={investigation:'Проверка аномалии',support:'Обращение в поддержку',incident:'Разбор инцидента'};
  return h('section',{class:'panel'},h('h2',{},'Просмотры сотрудниками'),
    note('Здесь видны сохранившиеся записи об открытии деталей ваших предупреждений под текущим псевдонимом.'),
    data.access?.length ? data.access.map(row=>box('access-row',
      h('strong',{},reasons[row.reason]||'Проверка'),
      h('time',{dateTime:new Date(row.at).toISOString()},dateText(row.at)+' · '+timeText(row.at)))) :
      note('В журнале нет таких просмотров.'));
}

const categories = {
  all:['Все',null],
  auth:['Входы и выходы',['login','logout','failed','security']],
  account:['Аккаунт',['profile','email','email_verified','password','credential','credential_removed']],
  apps:['Приложения и права',['launch','permission','permission_updated','permission_revoked']]
};
let category='all';
function categoryBar() {
  return box('trail-filters',Object.entries(categories).map(([id,[name]])=>{
    const node=button(name,null,()=>{
      category=id;limit=25;render();
      pane.querySelector('.trail-filters [aria-pressed="true"]')?.focus({preventScroll:true});
    },'soft');
    node.setAttribute('aria-pressed',String(category===id));
    return node;
  }));
}
const scopes={profile:'Профиль',email:'Электронная почта',phone:'Телефон',address:'Адрес',offline_access:'Доступ без активного сеанса'};
function scopeLabels(event) {
  const labels=(event.scopes||[]).filter(key=>Object.hasOwn(scopes,key)).map(key=>scopes[key]);
  return labels.length ? box('trail-scopes',labels.map(label=>h('span',{class:'chip'},label))) : null;
}

function timeline(events, overview = false) {
  const selected=categories[category][1];
  if (!overview && selected) events=events.filter(e=>selected.includes(e.kind) || (category==='apps'&&['login','logout'].includes(e.kind)&&!['portal','id'].includes(e.service)));
  const shown = onlyWarnings && !overview ? events.filter(warning) : events;
  const rows = [];
  let last;
  for (const e of shown.slice(0,overview ? 4 : limit)) {
    const day = dateText(e.at, {day:'numeric',month:'long', year:'numeric'});
    if (day!==last) rows.push(h('h3',{class:'day'},day));
    last = day;
    const title = kinds[e.kind] || 'Событие';
    const alert = e.risk>=40;
    rows.push(h('article',{class:'record'},
      h('time',{dateTime:new Date(e.at).toISOString()},timeText(e.at)),
      box('badge '+(alert?'warn':''),ico(alert?'alert':Object.hasOwn(services,e.service)?e.service:'portal')),
      box('record-copy',
        box('record-heading',h('strong',{},title), e.current && h('span',{class:'chip'},'Текущий вход')),
        note([services[e.service],e.device].filter(Boolean).join(' · ')),scopeLabels(e),
        alert && box('reason', h('strong',{},'Риск '+e.risk+' из 100'), (e.reasons||[]).map(reason=>h('p',{},reason)))),
      alert && (e.ack ? h('span',{class:'read'},ico('check'),'Прочитано') :
        button('Прочитано','check',()=>request('ack',{id:e.id},'Отмечено как прочитанное'),'small-btn'))
    ));
  }
  const checkbox = h('input',{type:'checkbox',checked:onlyWarnings,change:e=>{onlyWarnings=e.target.checked;limit=25;render();}});
  return h('section',{class:'panel timeline'},
    box('line',h('h2',{},overview?'Последние события':'Хронология'),overview ?
      navLink('history','Все события','text-link') : h('label',{class:'only-warnings'},checkbox,'Только новые предупреждения')),
    !overview && categoryBar(),
    !overview && ['account','apps'].includes(category) && note('Видны переходы с портала и события, переданные Mango ID. Список разрешений может быть неполным.'),
    !overview && root.dataset.devices && shown.some(e=>e.risk>=40) &&
      h('p',{class:'device-help'},'Не узнаёте вход? ',
        h('a',{href:root.dataset.devices,referrerpolicy:'no-referrer'},'Проверьте сеансы в Mango ID ↗')),
    rows.length ? rows : empty(onlyWarnings&&!overview?'Нет новых предупреждений':'Пока нет событий',
      service || category!=='all' ? 'Выберите другой раздел или снимите фильтр.' : 'Здесь появятся входы и переходы между сервисами.'),
    !overview && shown.length > limit && button('Показать ещё',null,()=>{limit+=25;render();},'soft more'));
}
function securityPanel(events) {
  const alerts = events.filter(warning);
  const top = alerts.reduce((acc,e)=>!acc||e.risk>acc.risk ? e : acc,null);
  return h('section',{class:'safety'+(top?' attention':'')},
    box('line',h('h2',{},ico('antifraud'),'Безопасность')),
    seal(),
    box('safety-summary',h('strong',{},top ? alerts.length+' '+plural(alerts.length,['предупреждение','предупреждения','предупреждений']) :
        events.length ? 'Нет новых предупреждений' : 'Ожидаем события'),
      h('p',{},top ? 'Наибольший риск — '+top.risk+' из 100. '+(top.reasons?.[0]||'Проверьте, узнаёте ли вы этот вход.') :
        'Здесь появятся события с оценкой риска от 40 из 100.')),
    top && root.dataset.devices && (top.kind==='login'||top.kind==='failed')?
      h('a',{class:'inverted',href:root.dataset.devices,rel:'noreferrer'},'Проверить сеансы Mango ID'):
      top?button('Открыть план восстановления',null,()=>{location.hash='antifraud';},'inverted'):
        button('Открыть хронологию',null,()=>{onlyWarnings=false;location.hash='history';},'inverted'));
}
function topics() {
  const topics = data.topics || [];
  const list = topics.filter(t=>t.count>0);
  const total = list.reduce((sum,t)=>sum+t.count,0);
  return section('Ваши интересы',
    note('Категории по числу переходов во всех сервисах.'),
    list.length ? list.map(t=>box('topic',box('line',h('strong',{},t.label),h('span',{},count(t.count))),h('progress',{value:t.count,max:total,'aria-label':t.label}))) :
      empty('Пока нет переходов','Откройте сервис через портал Mango.','chart'));
}

function chart(events) {
  const bins = [];
  const clock = new Date(data.now);
  const midnight = new Date(clock.getFullYear(),clock.getMonth(),clock.getDate());
  // A rolling retention interval can include a partial local day at both ends.
  const firstDay = new Date(midnight);
  firstDay.setDate(firstDay.getDate()-data.settings.days+1);
  const n = byHour ? 24 : data.settings.days + Number(events.some(e=>e.at<firstDay.getTime()));
  for (let i=0;i<n;i++) {
    const day = new Date(midnight);
    day.setDate(day.getDate()-(n-i-1));
    bins.push({key:byHour?i:day.toDateString(),label:byHour?String(i).padStart(2,'0')+':00':dateText(day,{day:'numeric',month:'short'}),value:0});
  }
  const index = new Map(bins.map(item=>[item.key,item]));
  for (const e of events) {
    const d = new Date(e.at);
    const bin = index.get(byHour?d.getHours():d.toDateString());
    if (bin) bin.value++;
  }
  const max = Math.max(1,...bins.map(b=>b.value));
  const status = h('p',{class:'hint','aria-live':'polite'});
  const graph = box('graph');
  const graphNote = () => {
    status.textContent = (byHour?'За весь период по часам':'По местному времени')+' · Максимум '+max+' '+plural(max,['событие','события','событий']);
  };
  graphNote();
  const bars = box('bars');
  const choose = i => {
    const item = bins[i];
    status.textContent = item.label+' · '+count(item.value)+' '+plural(item.value,['событие','события','событий']);
    for (const el of bars.children) el.classList.remove('active');
    bars.children[i].classList.add('active');
  };
  bins.forEach(({label,value},i)=>{
    const height = 98*value/max;
    const bar = h('button',{type:'button',class:'bar','aria-label':label+', событий '+value,
      tabindex:i===0?'0':'-1',click:()=>choose(i),pointerenter:()=>choose(i),focus:()=>choose(i),
      keydown:e=>{
        if (!['ArrowRight','ArrowLeft'].includes(e.key)) return;
        e.preventDefault();
        const next = (i+(e.key==='ArrowRight'?1:-1)+n)%n;
        bars.children[next].focus();
      }},
      s('svg',{viewBox:'0 0 10 100',preserveAspectRatio:'none','aria-hidden':'true'},
        s('rect',{x:0,y:100-height,width:10,height,rx:.85,ry:3})));
    bars.append(bar);
  });
  bars.addEventListener('pointerleave',()=>{graphNote();for(const el of bars.children)el.classList.remove('active');});
  const ticks = n<=8 ? [0,2,4,n-1] : [0,Math.round(n/4),Math.round(n/2),Math.round(n*.75),n-1];
  graph.append(bars,box('ticks',ticks.map(i=>h('span',{},bins[i].label))),status);
  const mode = (label, hour) => h('button',{type:'button','aria-pressed':String(hour===byHour),click:()=>{
    byHour=hour;
    render();
    pane.querySelector('.segment [aria-pressed=true]')?.focus({preventScroll:true});
  }},label);
  const metrics = [
    ['События',events.length],['Входы',events.filter(e=>e.kind==='login').length],
    ['Переходы',events.filter(e=>e.kind==='launch').length]
  ];
  return h('section',{class:'panel chart'},
    box('line',h('h2',{},'Активность'),box('segment',mode('Дни',false),mode('Часы',true))),
    box('numbers',metrics.map(([label,v])=>box('metric',h('span',{},label),h('strong',{},count(v))))),
    events.length ? graph : empty('Пока нет активности',service?'Измените фильтр по сервису.':'График появится, когда будут события.','chart'));
}

// Approximate land outlines in longitude/latitude. No map tiles or external geocoding.
function earth(regions) {
  const land = [
    '-168,65 -157,71 -137,69 -121,73 -107,70 -95,74 -77,72 -61,61 -57,51 -78,44 -81,25 -85,29 -97,26 -91,18 -78,9 -81,7 -104,18 -114,30 -124,39 -127,52 -142,60 -160,55 -154,62',
    '-81,9 -72,12 -59,7 -49,1 -35,-6 -42,-23 -55,-36 -68,-55 -74,-51 -73,-34 -77,-13 -81,-5',
    '-73,78 -57,83 -22,81 -19,68 -45,60 -54,67',
    '-17,15 -9,30 1,36 11,37 24,32 34,31 43,10 51,11 42,0 39,-15 32,-28 22,-35 17,-34 12,-20 8,-5 9,4 -5,5 -15,11',
    '-10,36 -9,43 3,49 9,55 5,59 20,70 31,70 39,65 58,70 74,72 94,77 109,73 133,72 144,69 165,70 179,65 164,60 158,51 152,61 138,55 132,42 121,38 122,28 110,20 109,11 102,5 99,14 91,22 83,17 77,7 71,23 57,26 50,30 55,18 43,13 35,30 26,37 20,41 15,44 17,38 10,45 4,43 -2,36',
    '113,-22 121,-18 131,-12 137,-15 143,-10 153,-26 149,-37 139,-36 132,-32 116,-35',
    '105,-5 113,-6 123,-8 117,-10 102,-8','110,7 118,6 115,-4 109,-3','131,-3 142,-3 153,-9 140,-9',
    '141,45 145,43 139,34 130,32 136,36','48,-13 50,-17 45,-25 43,-23','-7,57 -4,58 1,51 -5,50',
    '173,-35 178,-38 168,-46 166,-45','-25,66 -15,66 -14,64 -23,63'
  ];
  return s('svg',{viewBox:'-12 -14 744 382',class:'world','aria-hidden':'true'},
    s('g',{transform:'translate(360 177) scale(2 -2)'},land.map(points=>s('polygon',{points}))),
    [...regions].map(([key,region])=>s('g',{transform:'translate('+(360+region.lon*2)+' '+(177-region.lat*2)+')'},
      s('title',{},key),s('circle',{r:14,class:'halo'}),s('circle',{r:6,class:'point'}))));
}
function addRegion(event) {
  const trigger = event.currentTarget;
  if (!navigator.geolocation) return notify('Геолокация недоступна в этом браузере.',true);
  trigger.disabled=true;
  trigger.textContent='Определяем регион…';
  const error = ()=>{
    trigger.disabled=false;
    trigger.textContent='Разрешить и добавить регион';
    notify('Регион не добавлен. Проверьте разрешение на геолокацию в браузере.',true);
  };
  const round = x=>Math.round(x/5)*5;
  const id = data.events.find(e=>e.current)?.id;
  navigator.geolocation.getCurrentPosition(({coords})=>{
    if (!trigger.isConnected || !data.settings.location || !data.settings.enabled || !id ||
        data.events.find(e=>e.current)?.id!==id) return;
    trigger.disabled=false;
    trigger.textContent='Разрешить и добавить регион';
    request('region',{lat:round(coords.latitude),lon:round(coords.longitude)},'Регион добавлен к текущему входу');
  },error,{enableHighAccuracy:false,timeout:15000,maximumAge:0});
}
function devicePanel(events, overview=false) {
  const list = new Map();
  for (const e of events) {
    if (!e.device || e.device==='Устройство не определено') continue;
    const row = list.get(e.device) || {at:e.at,current:false,n:0};
    row.current ||= e.current;
    row.n++;
    list.set(e.device,row);
  }
  const rows = [...list.entries()].sort((a,b)=>Number(b[1].current)-Number(a[1].current));
  return h('section',{class:'panel devices'},
    box('line',h('h2',{},'Устройства'),overview && navLink('devices','Все','text-link')),
    !overview && note('Одинаковые описания объединены. Время указано по последнему событию.'),
    rows.length ? rows.slice(0,overview?3:rows.length).map(([name,info])=>box('device',box('badge',ico('devices')),
      box('copy',h('strong',{},name),note((info.current?'Текущий вход · ':'')+dateText(info.at)+', '+timeText(info.at)),
        !overview && note('Событий: '+count(info.n))))) : empty('Нет устройств','Здесь появятся сведения об устройствах.','devices'));
}
function mapPanel(events) {
  const regions = new Map();
  const current = data.events.find(e=>e.current && ['start','login'].includes(e.kind));
  if (data.settings.location) for (const e of events) {
    const point=e.region;
    if (!point || !['start','login'].includes(e.kind) || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
    const lat=Math.round(point.lat/5)*5, lon=Math.round(point.lon/5)*5;
    const key=Math.abs(lat)+'° '+(lat<0?'ю. ш.':'с. ш.')+' · '+Math.abs(lon)+'° '+(lon<0?'з. д.':'в. д.');
    const item = regions.get(key) || {lat,lon,n:0};
    item.n++;
    regions.set(key,item);
  }
  return section('Карта входов',
    note('Условная карта регионов. По вашему разрешению браузер округлит координаты до 5° перед отправкой. Точный адрес не сохраняется.'),
    regions.size ? [earth(regions),[...regions].map(([key,item])=>box('region',ico('pin'),key,h('strong',{},'× '+item.n)))] :
      empty(data.settings.location?'Регионов пока нет':'Карта выключена',
        data.settings.location?'Здесь будут видны входы с добавленными регионами.':'Чтобы отмечать регионы входов, включите эту возможность в настройках.','pin'),
    !data.settings.location ? navLink('settings','Открыть настройки','text-link') :
      !current ? note('Для этого сеанса нет записи о входе. Войдите в портал повторно, чтобы добавить регион.') :
      service && current.service!==service ? note('Снимите фильтр, чтобы увидеть текущий вход.') :
        (current.region ? note('Регион текущего входа уже добавлен.') :
        button('Разрешить и добавить регион','pin',addRegion,'primary add-region')));
}
// Only use the signed-in owner's existing risk signals. No transfer data is
// received from the wallet, added to analytics or passed in the URL.
function transferReview() {
  const flagged=signalsUnavailable?[]:data.events.filter(warning);
  const top=flagged.reduce((a,b)=>!a||b.risk>a.risk?b:a,null);
  return box('transfer-review',
    box('panel',box('line',h('h2',{},ico('antifraud'),'Mango Anti-Fraud')),
      box('transfer-status'+((top||signalsUnavailable)?' attention':''),
        h('strong',{},signalsUnavailable?'Не удалось обновить предупреждения':top?'Отложите перевод и проверьте входы':
          data.truncated?'Доступна часть истории':data.events.length?'Новых предупреждений в истории нет':'Пока нет данных о входах'),
        note(signalsUnavailable?'Повторите проверку перед переводом.':top?'Событий, требующих внимания — '+flagged.length+'. '+(top.reasons?.[0]||'Не подтверждайте перевод, если не узнаёте вход.'):
          'Оценка относится к событиям вашего аккаунта. Проверьте получателя самостоятельно.')),
      top && button('Показать предупреждения','alert',()=>{service='';onlyWarnings=true;location.hash='history'},'primary'),
      h('h3',{},'Перед отправкой'),
      h('ul',{},h('li',{},'Сравните имя и сумму с договорённостью.'),
        h('li',{},'Проверьте, нет ли похожего списания в кошельке.'),
        h('li',{},'Если просят назвать код, торопят или обещают возврат, свяжитесь с получателем другим способом.')),
      button('Проверить ещё раз','refresh',()=>request(),'soft')),
    transferLinks());
}
function transferLinks() {
  return box('panel',h('h2',{},'Сервисы SocialNet'),
      h('a',{class:'transfer-link',href:'https://social.mangoecosystem.ru/wallet',rel:'noreferrer'},
        ico('lock'),box('copy',h('strong',{},'Личный кошелёк'),note('Приватный режим, квитанции, видимость подарков и взносов')),ico('next')),
      h('a',{class:'transfer-link',href:'https://social.mangoecosystem.ru/videos?cinema=1',rel:'noreferrer'},
        ico('socialnet'),box('copy',h('strong',{},'Российское кино'),note('Подборка фильмов и фильтр по стране')),ico('next')));
}
let screened=false, signalsUnavailable=false;
function privacyToggle(){
  const b=button(screened?'Показать данные':'Скрыть данные','lock',()=>{screened=!screened;render();if(!screened)request();document.getElementById('fp-screen')?.focus()});
  b.id='fp-screen';b.setAttribute('aria-pressed',String(screened));return b;
}

// Local inspection only. Never turn pasted addresses into clickable links.
const mangoDomains = new Set(['mangoecosystem.ru','id.mangoecosystem.ru','cloud.mangoecosystem.ru',
  'social.mangoecosystem.ru','messenger.mangoecosystem.ru']);
function inspectAddress(raw, display='') {
  const input=raw.trim();
  if (!input || input.length>4096 || /[\u0000-\u0020\u007f\\\u200b-\u200f\u202a-\u202e\u2066-\u2069]/u.test(input))
    throw Error('Введите полный адрес без пробелов и скрытых знаков.');
  if (/^tel:\+?[0-9-]{3,20}$/i.test(input))
    return {phone:input.slice(4)};
  if (!/^https?:\/\/[^/?#]/i.test(input)) throw Error('Поддерживаются адреса http, https и телефонные ссылки tel. Запуск приложений отключён.');
  let url;
  try {url=new URL(input);} catch {throw Error('Не удалось разобрать ссылку. Проверьте адрес.');}
  const host=url.hostname;
  const original=input.split('/')[2].split(/[?#]/)[0].split('@').at(-1);
  const warnings=[];
  const http=url.protocol==='http:';
  const ip=/^(?:\d+\.){3}\d+$/.test(host)||host.startsWith('[');
  const hasIdentity=!!(url.username||url.password);
  if (http) warnings.push('Соединение без HTTPS. Не вводите данные карты, пароль или код.');
  if (ip) warnings.push('Вместо домена указан IP-адрес. По нему сложно проверить получателя.');
  if (url.port) warnings.push('Адрес использует нестандартный порт.');
  if (hasIdentity) warnings.push('Ссылка содержит данные перед @. Сайт назначения указан после этого знака.');
  if (/(^|\.)xn--/i.test(host) || original.toLowerCase()!==url.host)
    warnings.push('В написании адреса могут быть похожие буквы или особая кодировка. Сравните обе формы.');
  if (display.trim()) {
    try {
      const label=display.trim();
      const shown=new URL(/^https?:\/\//i.test(label)?label:'https://'+label);
      if (shown.host!==url.host || shown.username || shown.password || !/^https?:$/.test(shown.protocol))
        warnings.push('Подпись ссылки и фактический адрес различаются.');
    } catch {warnings.push('Не удалось подтвердить домен из подписи.');}
  }
  const official=!http&&!url.port&&!hasIdentity&&mangoDomains.has(host);
  let transition=url;
  const visited=new Set([url.origin+url.pathname]);
  if(['vk.ru','vk.com','m.vk.ru','m.vk.com'].includes(host)&&url.pathname==='/blank.php'&&url.searchParams.has('rkn'))
    warnings.push('Промежуточная страница VK. Параметр rkn не подтверждает владельца, регистрацию или безопасность. Конечная страница неизвестна.');
  for(let i=0;i<5;i++){
    const target=[...transition.searchParams].find(([k,v])=>/^(?:url|to|u|next|continue|redirect|redirect_uri|redirect_url|return_url|back|target|dest)$/i.test(k)&&/^(?:https?:)?\/\//i.test(v));
    if(!target)break;
    try{transition=new URL(target[1],transition);}catch{warnings.push('Вложенный адрес разобрать не удалось.');break;}
    if(visited.has(transition.origin+transition.pathname)){
      warnings.push('Возможна петля переходов. Адрес повторяется. Очистите поле и вернитесь к исходному сайту.');break;
    }
    visited.add(transition.origin+transition.pathname);
    warnings.push('В параметрах указан возможный переход на '+transition.host+'. Реальное перенаправление не проверялось.');
    if(i===4)warnings.push('Разбор остановлен на пятом вложенном адресе.');
  }
  if (!official && /mango|mang0|манго/i.test(original+' '+host)) warnings.push('Этот адрес не совпадает с известными адресами Mango.');
  // Preserve encoding and ordering of all other parameters, including repeated keys.
  const query=url.search.slice(1).split('&');
  const tracking=/^(?:utm_(?:source|medium|campaign|term|content|id)|gclid|fbclid|yclid|_openstat)$/i;
  const keep=query.filter(part=>{
    // Decode only the name for comparison. Keep malformed fields unchanged.
    try{return !tracking.test(decodeURIComponent(part.split('=',1)[0]));}
    catch{return true;}
  });
  let clean='';
  if (keep.length<query.length && !warnings.length && !hasIdentity && !http && !ip && !url.port &&
      ![...url.searchParams.keys()].some(k=>/auth|sign|x-amz|token|ticket|key|password|code|session|secret/i.test(k))){
    url.search=keep.join('&');
    clean=url.href;
  }
  return {host:url.host,original,official,warnings,clean};
}

let clearInspection;
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearInspection?.()});
window.addEventListener('pagehide',()=>clearInspection?.());
function appAction(text){
  const value=text.trim();
  if(value.length>4096||/[\u0000-\u0020\u007f]/.test(value))return null;
  if(/^sms(?:to)?:/i.test(value))return ['Сообщения','Создание СМС. Проверьте номер и возможную плату.'];
  if(/^mailto:/i.test(value))return ['Почта','Создание письма. Проверьте адрес, копии и тему.'];
  if(/^tg:\/\//i.test(value))return ['Telegram',/^tg:\/\/resolve[/?]/i.test(value)?'Переход к аккаунту, боту или каналу.':'Открытие внутренней ссылки. Точное действие неизвестно.'];
  if(/^whatsapp:\/\/send[?/]/i.test(value))return ['WhatsApp','Подготовка сообщения для отправки.'];
  if(/^market:\/\/details[?/]/i.test(value))return ['Магазин приложений','Переход на страницу приложения. Перед установкой проверьте разработчика.'];
  return null;
}
function recoveryPanel(){
  const list=[['access','Завершить чужие сеансы с доверенного устройства'],['password','Сменить пароль и проверить способы входа'],
    ['bank','Если затронуты деньги, связаться с банком по номеру с карты'],
    ['support','Предупредить поддержку затронутого сервиса'],['review','Повторно проверить доступ и операции']];
  const panel=h('section',{class:'panel privacy-inspect'},h('h2',{},'План восстановления'),
    note('При угрозе списания сразу звоните в банк. Отметки не выполняют действий за вас.'),
    note(data.settings.enabled?'Галочки сохраняются в личной истории и видны на ваших устройствах. Снимите их, чтобы удалить отметки.':
      'История выключена. Отметки доступны только до ухода с этой страницы.'));
  const done=new Set(data.recovery||[]);
  const status=h('p',{role:'status'});
  function update(){status.textContent='Отмечено '+done.size+' из '+list.length;}
  for(const [step,label] of list){
    const field=h('input',{type:'checkbox',checked:done.has(step)});
    field.addEventListener('change',async()=>{
      if(!data.settings.enabled){
        if(field.checked)done.add(step);else done.delete(step);
        update();return;
      }
      const checked=field.checked;
      field.checked=!checked;
      await request('recovery',{step,done:checked},checked?'Шаг отмечен':'Отметка снята');
      pane.querySelector('[data-step="'+step+'"]')?.focus({preventScroll:true});
    });
    field.dataset.step=step;
    panel.append(h('label',{},field,' '+label));
  }
  update();panel.append(status,h('a',{class:'soft',href:'/safety#contacts'},'Как связаться с поддержкой'));
  return panel;
}
function practicePanel(){
  const card=h('section',{class:'panel privacy-inspect'},h('h2',{},'Тренировка безопасности'));
  const stage=box('quiz-options');
  const guide=[
    'Помощь ребёнку в интернете',
    '1. Сначала спросите, что произошло. Поблагодарите ребёнка за обращение и не обвиняйте его.',
    '2. Не просите передавать вам пароль или одноразовый код. Ребёнок может сам открыть настройки вместе с вами.',
    '3. При угрозе прекратите переписку. Вместе заблокируйте отправителя и отправьте жалобу в приложении. Не пересылайте личные фотографии.',
    '4. При непосредственной опасности обратитесь в местные экстренные службы.',
    '5. Договоритесь, к кому ещё можно обратиться и когда вместе проверить результат.'
  ];
  const download=button('Скачать памятку для родителей','download',()=>{
    const url=URL.createObjectURL(new Blob(['\uFEFF'+guide.join('\n\n')],{type:'text/plain;charset=utf-8'}));
    h('a',{href:url,download:'Mango-помощь-ребёнку.txt'}).click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  });
  const tasks=[
    ['В чате «поддержка» просит код для разблокировки. Как проверить запрос?',
      ['Отправить код в чат','Открыть поддержку из приложения','Ответить на указанный номер'],1,
      'Выйдите из переписки и откройте поддержку самостоятельно. Имя, аватар и номер можно подменить.'],
    ['Учебная реакция стоит 80 ₽. Канал «Север» получит выплату после удержания комиссии. Кому вы отправляете реакцию и сколько спишут?',
      ['Каналу «Север» · 80 ₽','Автору комментария · 80 ₽','Каналу «Север» · 0 ₽'],0,
      'Комиссия получателя не меняет показанную сумму списания. Настоящего платежа здесь нет.'],
    ['Коллеге нужно прочитать один документ из папки «Квартал». Что выдать?',
      ['Доступ редактора ко всей папке','Общедоступную ссылку на папку','Чтение одного файла по приглашению'],2,
      'Оставьте только нужное право на один файл. После завершения работы отзовите доступ.'],
    ['Учебный файл «План.pdf» помещён в карантин. Файл нужен сегодня. Как поступить?',
      ['Отключить защиту','Оставить файл закрытым и запросить пересмотр'],1,
      'Сначала дождитесь результата пересмотра. Восстанавливать файл до проверки рискованно.']
  ];
  let score=0;
  function start(){
    stage.replaceChildren(note('Четыре вымышленные ситуации. Правильные ответы считаются только на этой странице. Файлы и обращения не отправляются.'),
      button('Начать тренировку',null,()=>{score=0;show(0);},'primary'));
  }
  function show(i){
    const [prompt,options,correct,explanation]=tasks[i];
    const answer=box('lesson-result');
    answer.setAttribute('role','status');
    const controls=options.map((option,n)=>button(option,null,()=>{
      for(const b of controls)b.disabled=true;
      if(n===correct)score++;
      answer.append(h('strong',{},n===correct?'Верно':'Правильный ответ — '+options[correct]),h('p',{},explanation));
      const last=i===tasks.length-1;
      const next=button(last?'Оформить учебный пересмотр':'Дальше',null,()=>{
        if(!last)return show(i+1);
        stage.replaceChildren(h('h3',{},'Учебное обращение принято'),
          note('Реальных изменений нет. Правильных ответов — '+score+' из '+tasks.length+'.'),button('Пройти снова',null,start));
        stage.querySelector('button').focus();
      },'primary');
      stage.append(next);next.focus();
    }));
    stage.replaceChildren(note('Шаг '+(i+1)+' из '+tasks.length),h('h3',{},prompt),...controls,answer);
    controls[0].focus();
  }
  start();
  card.append(stage,h('details',{},h('summary',{},guide[0]),guide.slice(1).map(note)),download);
  return card;
}

function protection() {
  const link=h('input',{type:'text',id:'check-url',inputmode:'url',autocomplete:'off',autocorrect:'off',autocapitalize:'none',spellcheck:'false',maxlength:4096,placeholder:'https://…'});
  const label=h('input',{type:'text',id:'check-label',autocomplete:'off',spellcheck:'false',maxlength:253,placeholder:'Пример — mangoecosystem.ru'});
  const out=h('section',{class:'address-result','aria-live':'polite'});
  const clear=()=>out.replaceChildren();
  const cancel=()=>{link.value='';label.value='';clear();link.focus();};
  link.addEventListener('input',clear);
  label.addEventListener('input',clear);
  function inspect(){
    clear();
    let result;
    const action=appAction(link.value);
    if(action){
      out.append(h('h3',{},action[0]),note(action[1]),note('Приложение не запущено. Данные ссылки остаются на устройстве.'));
      return;
    }
    try {result=inspectAddress(link.value,label.value);}
    catch (e) {out.append(note(e.message));return;}
    if(result.phone){
      out.append(h('h3',{},'Вызов номера'),h('bdi',{dir:'ltr'},result.phone),
        note('Номер звонящего можно подменить. Проверьте его по независимому источнику.'),
        h('a',{class:'text-link',href:'/safety#contacts'},'Официальные каналы Mango и SocialNet'),
        h('a',{class:'soft',href:'tel:'+result.phone},'Перейти к набору номера'));
      return;
    }
    out.append(note('Адрес назначения'),h('bdi',{dir:'ltr'},result.host));
    if(result.original!==result.host) out.append(note('Написание в ссылке'),h('bdi',{dir:'ltr'},result.original));
    out.append(note(result.official?'Домен есть в списке Mango. Содержимое страницы и дальнейшие переходы не проверялись.':
      'Репутация сайта · Нет данных. Не сообщайте пароли и коды незнакомому сайту.'));
    for(const warn of result.warnings) out.append(box('address-alert',ico('alert'),h('span',{},warn)));
    if(!result.official)out.append(h('a',{href:'https://mangoecosystem.ru/',class:'soft',rel:'noreferrer noopener'},'Открыть официальный сайт Mango'));
    if(result.clean)out.append(button('Скопировать без рекламных меток','check',async()=>{
      try{await navigator.clipboard.writeText(result.clean);notify('Ссылка скопирована без рекламных меток');}
      catch{notify('Копирование недоступно в этом браузере',true);}
    }));
  }
  for(const field of [link,label])field.addEventListener('keydown',e=>{if(e.key==='Enter')inspect();if(e.key==='Escape')cancel();});
  const steps={
    'Сообщил пароль или код входа':['На доверенном устройстве завершите незнакомые сеансы Mango ID.','Смените пароль и проверьте способы входа и резервную почту.','Проверьте разрешения приложений и предупредите контакты о подозрительных сообщениях.'],
    'Передал код подтверждения платежа':['Откройте приложение банка самостоятельно. Проверьте сумму, статус и получателя операции.','Позвоните в банк по номеру на карте. Уточните возможность отмены платежа и блокировки карты.','Никому не передавайте следующий код, даже если вам предлагают возврат.'],
    'Потерял телефон':['На другом устройстве завершите сеанс потерянного телефона.','Свяжитесь с оператором для блокировки SIM-карты.','Воспользуйтесь штатным поиском устройства, затем проверьте настройки входа.'],
    'Отправил деньги':['Сразу свяжитесь с банком через официальное приложение или по номеру на карте.','Уточните возможность остановки операции и заблокируйте скомпрометированную карту.','Сохраните номер операции и переписку. Никому не передавайте коды возврата.'],
    'Открыл подозрительное вложение':['Закройте файл. Если он запускался, отключите устройство от сети.','С другого устройства проверьте активные сеансы. Сообщите о происшествии своей службе поддержки.','Выполните проверку штатным средством защиты и не пересылайте сам файл.'],
    'Не доверяю этому чату':['Прекратите разговор. Не устанавливайте приложения по просьбе собеседника.','Самостоятельно откройте знакомое приложение или позвоните по ранее сохранённому номеру.','Проверьте просьбу другим способом связи, прежде чем отправлять данные или деньги.']
  };
  const host=box('qr-reader');
  const address=box('inspection',note('Адрес разбирается только в браузере. Проверка не открывает сайт и не сохраняет ссылку в истории Mango.'),
      h('label',{},'Ссылка',link),h('label',{},'Домен в подписи · необязательно',label),
      box('safety-actions',button('Проверить','antifraud',inspect,'primary'),button('Очистить','close',cancel)),out);
  let wipe;
  clearInspection=()=>{wipe?.();link.value='';label.value='';clear();};
  const switcher=box('qr-mode');
  const select=async qr=>{
    clearInspection?.();
    address.hidden=qr;
    host.hidden=!qr;
    linkMode.setAttribute('aria-pressed',String(!qr));
    qrMode.setAttribute('aria-pressed',String(qr));
    if(qr&&!wipe){
      host.replaceChildren(note('Загружаем сканер…'));
      try{
        const {showReader}=await import('./footprint-qr.js');
        if(host.isConnected&&!host.hidden&&!wipe)wipe=showReader(host,{h,box,note,button,inspect:inspectAddress});
      }catch{host.replaceChildren(note('Сканер пока недоступен. Повторите попытку.'));}
    }
  };
  const linkMode=button('Ссылка',null,()=>{if(address.hidden)select(false)});
  const qrMode=button('QR-код',null,()=>{if(host.hidden||!wipe)select(true)});
  switcher.append(linkMode,qrMode);
  select(false);
  return box('safety-grid',
    box('panel safety-card',h('h2',{},'Проверить ссылку или QR-код'),switcher,address,host),
    box('panel safety-card',h('h2',{},'Кажется, меня обманули'),note('Выберите ситуацию. Эти действия можно выполнить до ответа поддержки.'),
      Object.entries(steps).map(([title,items])=>h('details',{},h('summary',{},title),h('ol',{},items.map(item=>h('li',{},item))))),
      root.dataset.devices&&h('a',{class:'soft',href:root.dataset.devices,rel:'noreferrer'},'Проверить сеансы Mango ID',ico('next')),
      h('a',{class:'text-link',href:'/safety'},'Памятка без входа в аккаунт'),
      navLink('history','Открыть историю событий','text-link')),
    recoveryPanel(),practicePanel());
}

function render() {
  clearInspection?.();
  clearInspection=undefined;
  const {enabled, days, interests} = data.settings;
  if(screened) {
    pane.replaceChildren(header(),box('shell body',box('panel blank',ico('lock'),
      h('h2',{},'Личные данные скрыты'),note('Режим действует на этой странице до обновления.'),
      h('div',{class:'screened-guide'},h('h3',{},'Кто видит данные'),
        note('История, интересы и регионы доступны владельцу.'),
        note('Предупреждения под псевдонимом доступны сотрудникам с правом просмотра.'),
        note('Подключённые приложения получают только разрешённые категории данных.')),
      privacyToggle())));
    setTheme();return;
  }
  const view=currentView();
  const events = service ? data.events.filter(e=>e.service===service) : data.events;
  const status=box('summary',h('span',{class:enabled?'on':'off'},enabled?'История включена':'История выключена'),
    enabled&&h('span',{},'За '+days+' дней'), h('span',{},data.linked?'Mango ID подключён':'Без синхронизации с Mango ID'));
  const heading=box('heading',box('title',h('h1',{},'Цифровой след'),status),privacyToggle(),enabled&&download());
  const nav = box('navigation', h('nav',{'aria-label':'Цифровой след'},
    Object.entries(views).map(([id,label])=>h('a',{href:'#'+id,'aria-current':view===id?'page':null},ico(id),label))),
    view!=='settings'&&view!=='transfers'&&view!=='antifraud'&&filters());
  let content;
  if (view==='antifraud') content=protection();
  else if (!enabled) content = view==='transfers' ? box('transfer-review',settings(true),transferLinks()) : settings(true);
  else if (view==='settings') content = settings();
  else if (view==='transfers') content = transferReview();
  else if (view==='history') content = box('side',alertSummary(events),timeline(events),accessLog());
  else if (view==='devices') content = box('device-grid',devicePanel(events),mapPanel(events));
  else content = box('dashboard',chart(events),securityPanel(events),timeline(events,true),
    box('side', devicePanel(events,true),interests&&topics()));
  pane.replaceChildren(header(),box('shell body',heading,enabled?nav:box('safety-actions',navLink(view==='antifraud'?'settings':'antifraud',view==='antifraud'?'Настройки истории':'Защита от мошенничества','soft')),
    data.truncated && view!=='settings' && box('notice',ico('history'),'Данные могут быть неполными. История вмещает до 500 событий.'),
    view==='overview'&&data.review&&data.review.next<=data.now&&box('notice',ico('lock'),navLink('settings','Пора повторить проверку приватности','text-link')),
    content,(!enabled||view==='settings'||view==='overview')&&socialTrail(),box('foot',ico('lock'),'Личный раздел Mango',h('span',{},'Обновлено в '+timeText(data.now)))));
  setTheme();
}
window.addEventListener('hashchange',()=>{
  if (data) {limit=25;category='all';render();window.scrollTo(0,0);if(currentView()==='transfers'&&!screened)request();}
});
// Do not restore a previous session's personal information with Back/Forward.
window.addEventListener('pagehide',e=>{
  if (e.persisted) {
    data=null;
    root.replaceChildren();
  }
});
window.addEventListener('pageshow',e=>{if (e.persisted) location.reload();});
pane.replaceChildren(header(),box('shell',box('blank',note('Загружаем настройки истории…'))));
setTheme();
request();

function trailCsv(data) {
    const lines = [];
    function field(value) {
        const text = value == null ? "" : String(value);
        // Prevent formula interpretation when the file is opened by a spreadsheet.
        const prefix = /^[\s\u0000-\u001f]*[=+@-]|^[\r\n\t]/u.test(text) ? "'" : "";
        return '"' + prefix + text.replaceAll('"', '""') + '"';
    }
    function row(...values) { lines.push(values.map(field).join(",")); }
    function walk(key, value) {
        if (value === null || typeof value !== "object")
            return row(key, "", value);
        const entries = Object.entries(value);
        if (!entries.length)
            row(key, "", Array.isArray(value) ? "[]" : "{}");
        for (const [k, v] of entries) {
            if (v && typeof v === "object")
                walk(key ? key + "." + k : k, v);
            else
                row(key, k, v);
        }
    }
    row("Раздел", "Поле", "Значение");
    walk("", data);
    return "\uFEFF" + lines.join("\r\n") + "\r\n";
}
function trailArchive(json, csv) {
    const utf8 = new TextEncoder();
    const files = [], directory = [];
    let offset = 0, size = 0;
    for (const [name, text] of [["history.json", json], ["history.csv", csv]]) {
        const filename = utf8.encode(name), body = utf8.encode(text);
        let crc = -1;
        for (const byte of body) {
            crc ^= byte;
            for (let i = 0; i < 8; i++)
                crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(6, 0x800, true);
        local.setUint16(12, 33, true); // 1980-01-01
        local.setUint32(14, ~crc, true);
        local.setUint32(18, body.length, true);
        local.setUint32(22, body.length, true);
        local.setUint16(26, filename.length, true);
        const central = new DataView(new ArrayBuffer(46));
        central.setUint32(0, 0x02014b50, true);
        central.setUint16(4, 20, true);
        new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
        central.setUint32(42, offset, true);
        files.push(local.buffer, filename, body);
        directory.push(central.buffer, filename);
        offset += local.byteLength + filename.length + body.length;
        size += central.byteLength + filename.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, 2, true);
    end.setUint16(10, 2, true);
    end.setUint32(12, size, true);
    end.setUint32(16, offset, true);
    return new Blob([...files, ...directory, end.buffer], { type: "application/zip" });
}
function downloadTrail(snapshot, format, name) {
    const json = JSON.stringify(snapshot, null, 2);
    const blob = format === "zip" ? trailArchive(json, trailCsv(snapshot))
        : format === "csv" ? new Blob([trailCsv(snapshot)], { type: "text/csv;charset=utf-8" })
            : new Blob([json], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name + "." + format;
    document.body.appendChild(a);
    try {
        a.click();
    }
    finally {
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
}
