import {escape as e} from './security.js';
import {domain} from './team-store.js';

const number=n=>n.toLocaleString('ru-RU');
const rows=entries=>entries.map(([key,value])=>`<div class="item"><dt>${e(key)}</dt><dd>${e(String(value))}</dd></div>`).join('');
const metrics=entries=>entries.map(([label,value])=>`<article><span>${label}</span><strong>${number(value)}</strong></article>`).join('');
function bar(label,value,total){
 return `<div class="bar"><span>${label}</span><progress aria-label="${label}" max="${Math.max(1,total)}" value="${Math.min(value,total)}"></progress><strong>${number(value)}</strong></div>`;
}

export function teamAdmin(project,s,cfg){
 const ai=project==='ai',title=ai?'Mango AI':'Mango Mail';
 const user=cfg.dailyUser??20,total=cfg.dailyTotal??200,remaining=Math.max(0,total-s.hits);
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
 <nav aria-label="Рабочее пространство"><a class="primary" href="/work#${project}">${ai?'Открыть помощника':'Моя почта'} ↗</a>
 ${ai?'':'<a href="/work#people">Мои команды</a><a href="/work#calendar">Календарь</a><a href="/work#board">Доски</a>'}
 <a href="https://id.mangoecosystem.ru/admin/mango-ecosystem/console/mango/ops">Мониторинг</a></nav>
 </main></body></html>`;
}
