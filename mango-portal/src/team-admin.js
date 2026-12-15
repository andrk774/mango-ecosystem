import {escape as e} from './security.js';
import {domain} from './team-store.js';

const number=n=>n.toLocaleString('ru-RU');
const rows=entries=>entries.map(([key,value])=>`<div class="item"><dt>${e(key)}</dt><dd>${e(String(value))}</dd></div>`).join('');
const metrics=entries=>entries.map(([label,value])=>`<article><span>${label}</span><strong>${number(value)}</strong></article>`).join('');
function bar(label,value,total){
 return `<div class="bar"><span>${label}</span><progress aria-label="${label}" max="${Math.max(1,total)}" value="${Math.min(value,total)}"></progress><strong>${number(value)}</strong></div>`;
}

function editor(project,options,cfg){
 const {csrf,policy:p,history,saved,error}=options;
 if(!csrf||!p)return '';
 const ai=project==='ai';
 const input=(label,name,value,max)=>`<label>${label}<input required min="0" max="${max}" step="1" type="number" inputmode="numeric" name="${name}" value="${value}"><small>От 0 до ${number(max)}</small></label>`;
 const entries=history.map(h=>{
  const stamp=new Date(h.changed).toISOString().slice(0,16).replace('T',' ');
  const value=h.per_user===null?'По умолчанию':ai?`${number(h.per_user)} на человека · ${number(h.total)} всего`:`${number(h.per_user)} в час`;
  return `<li><strong>${value}</strong><br><small>${stamp} UTC · ID ${e(h.operator)}</small></li>`;
 }).join('');
 return `<div class="pair"><section class="card"><h2>Лимиты ${ai?'запросов':'отправки'}</h2>
 ${error?`<p role="alert">${e(error)}</p>`:saved?'<p role="status">Лимиты сохранены</p>':''}
 <form method="post" action="/work/admin/${project}">
 <input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="revision" value="${p.revision}">
 <div class="limits">${input(ai?'На человека в день':'Писем с ящика за час','perUser',p.perUser,p.cap)}
 ${ai?input('Всего в день','total',p.total,cfg.dailyTotal??200):''}</div>
 <p>${ai?'Ноль приостанавливает обращения к модели. Локальный режим остаётся доступным. Расход за сегодня сохраняется.':'Лимит учитывает последние 60 минут. Ноль приостанавливает отправку. Входящие письма и очередь продолжат обрабатываться.'}</p>
 <div class="actions"><button name="mode" value="save">Сохранить</button><button name="mode" value="reset" formnovalidate>По умолчанию</button></div>
 </form></section><section class="card"><h2>История лимитов</h2>${entries?`<ol>${entries}</ol>`:'<p>Действуют исходные настройки сервера.</p>'}</section></div>`;
}

export function teamAdmin(project,s,cfg,options={}){
 const ai=project==='ai',title=ai?'Mango AI':'Mango Mail';
 const user=options.policy?.perUser??cfg.dailyUser??20,total=options.policy?.total??cfg.dailyTotal??200,remaining=Math.max(0,total-s.hits);
 const gateway=!!(cfg.aiKey&&cfg.model&&cfg.aiURL&&user&&total);
 const cards=ai?[
  ['Запросы сегодня',s.hits],['Пользователи',s.users],['Лимит на человека',user],['Остаток на день',remaining]
 ]:[['Ящики',s.accounts],['Письма',s.total],['В очереди',s.queued],['Ошибки доставки',s.failed]];
 const status=ai?(gateway?'Шлюз настроен':'Локальный режим'):(cfg.relayKey?'Внешняя доставка настроена':'Внутренняя почта');
 const chart=ai?
  bar('Использовано',s.hits,total)+bar('Доступно',remaining,total):
  bar('Доставлено',s.delivered,s.total)+bar('В очереди',s.queued,s.total)+bar('С ошибкой',s.failed,s.total);
 const details=ai?[
  ['Модель',cfg.model||'Не выбрана'],['Дневной лимит',number(total)],['Обновление лимита','00:00 UTC']
 ]:[['Домен',domain],['Команды',number(s.spaces)],['События',number(s.events)],['Карточки задач',number(s.cards)]];
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>${title} · Управление</title><link rel="stylesheet" href="/projects.css"><link rel="stylesheet" href="/team-admin.css"><script defer src="/projects.js"></script></head>
 <body><main><mango-projects current="${project}"></mango-projects>
 <div class="intro"><div><span class="label">Панель управления</span><h1>${ai?'Использование модели':'Доставка почты'}</h1></div>
 <a href="/work/admin/${project}">Обновить ↻</a></div>
 <section class="metrics" aria-label="Показатели">${metrics(cards)}</section>
 <div class="pair"><section class="card"><h2>${ai?'Запросы за день':'Состояние доставки'}</h2>
 ${chart}<p>${ai?'Учитываются обращения к шлюзу, включая неудачные попытки. Локальные выдержки не расходуют лимит.':'Сводка по сохранённым письмам всех ящиков, включая внутреннюю переписку.'}</p></section>
 <section class="card"><h2>${ai?'Параметры шлюза':'Рабочее пространство'}</h2><span class="badge">${status}</span><dl>${rows(details)}</dl></section></div>
 ${editor(project,options,cfg)}
 <nav aria-label="Рабочее пространство"><a class="primary" href="/work#${project}">${ai?'Открыть помощника':'Моя почта'} ↗</a>
 ${ai?'':'<a href="/work#people">Мои команды</a><a href="/work#calendar">Календарь</a><a href="/work#board">Доски</a>'}
 <a href="https://id.mangoecosystem.ru/admin/mango-ecosystem/console/mango/ops">Мониторинг</a></nav>
 </main></body></html>`;
}
