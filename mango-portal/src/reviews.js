import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Problem,field,ensure} from './team-store.js';
import {escape as e,equal} from './security.js';
import {opsAccess} from './ops-access.js';

const products={
 '/ops/doctor':'Cloud Doctor','/ops/bulletins':'Threat Intelligence','/ops/audit':'Security Audit'
};
const categories={
 '/ops/bulletins':{open:'Новая сводка',review:'На рассмотрении',done:'Обработано'},
 '/ops/audit':{open:'К проверке',review:'В работе',done:'Завершено'}
};
const priorities={high:'Высокий',normal:'Обычный',low:'Низкий'};
const asTime=value=>new Date(value).toLocaleString('ru',{timeZone:'UTC'})+' UTC';
const panel=(path,body)=>`<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${products[path]} · Mango</title>
<link rel="stylesheet" href="/reviews.css"></head><body><main><section class="review">
<div class="links"><a href="/ops">← Мониторинг</a>
${Object.entries(products).map(([url,label])=>`<a href="${url}" ${path===url?'aria-current="page"':''}>${label}</a>`).join('')}</div>
<h1>${products[path]}</h1>${body}</section></main></body></html>`;

export function diagnose({checks}){
 const counts={down:0,pending:0,slow:0,up:0};
 const recommendations={
  down:['Подтверждён сбой','Проверьте журнал сервиса и последние изменения. Передайте время сбоя ответственному за сервис.'],
  pending:['Ожидается повторная проверка','Дождитесь следующего замера через минуту и сравните его с текущим.'],
  slow:['Долгий ответ','Сравните время ответа с обычным для этого сервиса. Проверьте очередь запросов и загрузку ресурсов.'],
  up:['Сервис отвечает','']
 };
 const rows=checks.map(({name,ms,state})=>{
  const level=state==='up'&&ms>=1500?'slow':state;
  counts[level]++;
  const [label,advice]=recommendations[level];
  return {name,ms,level,label,advice};
 });
 const order=Object.keys(counts);
 rows.sort((a,b)=>order.indexOf(a.level)-order.indexOf(b.level)||(b.ms??-1)-(a.ms??-1));
 return {counts,rows};
}

export function doctorPage(data){
 const {counts,rows}=diagnose(data),issues=rows.length-counts.up;
 return panel('/ops/doctor',`<p>Диагностика по последней проверке мониторинга. Порог долгого ответа — 1 500 мс. Рекомендации основаны на правилах.</p>
 <div class="links"><a href="/ops/doctor">Обновить</a>${data.checkedAt?'Замер · '+e(asTime(data.checkedAt)):''}</div>
 ${!rows.length?`<article><h2>Нет свежих показателей</h2><p>Проверьте работу сборщика метрик и время на сервере. Через минуту обновите страницу.</p></article>`:
 `<article><h2>${issues?'Требуют внимания · '+issues+' из '+rows.length:'Отклонений в замере нет'}</h2>
 <p>Сбои · ${counts.down} &nbsp; Повторные проверки · ${counts.pending} &nbsp; Долгие ответы · ${counts.slow} &nbsp; В норме · ${counts.up}</p>
 ${counts.down>1?'<p>Есть несколько сбоев. Сопоставьте время событий и проверьте состояние общих зависимостей.</p>':''}</article>
 ${rows.map(x=>`<article class="${x.level}"><div class="links"><strong>${e(x.name)}</strong>
 <span>${x.label} · ${x.ms===null?'время неизвестно':x.ms+' мс'}</span></div>${x.advice?`<p>${x.advice}</p>`:''}</article>`).join('')}`}
 ${data.events.length?`<article><h2>Последние события</h2>${data.events.map(x=>`<p>${e(asTime(x.at))} · ${e(x.name)} · ${e(x.event)}</p>`).join('')}</article>`:''}`);
}

// Each entry is immutable. A status change, a note and the actor are written together.
// The record and event sequence stay independent of the monitoring history cutoff.
export function openReviews(directory){
 const memory=directory===':memory:';
 if(!memory)mkdirSync(directory,{mode:0o700,recursive:true});
 const path=memory?directory:join(directory,'reviews.sqlite');
 const db=new DatabaseSync(path);
 if(!memory)chmodSync(path,0o600);
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2500; PRAGMA journal_mode=WAL; PRAGMA max_page_count=16384;
 CREATE TABLE IF NOT EXISTS entries(
  id INTEGER PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,source TEXT NOT NULL,
  person TEXT NOT NULL,priority TEXT NOT NULL,due TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS byKind ON entries(kind);
 CREATE TABLE IF NOT EXISTS updates(
  stamp TEXT PRIMARY KEY,entry INTEGER NOT NULL REFERENCES entries(id),
  revision INTEGER NOT NULL,state TEXT NOT NULL,body TEXT NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL,
  UNIQUE(entry,revision));`);
 function write(kind,sub,x){
  ensure(Object.hasOwn(categories,kind));
  ensure(typeof x.stamp==='string'&&/^[a-f0-9-]{36}$/.test(x.stamp));
  const actor=createHash('sha256').update(sub).digest('hex').slice(0,16);
  const body=field(x.body,2000);
  db.exec('BEGIN IMMEDIATE');
  try{
   const existing=db.prepare('SELECT u.*,e.* FROM updates u JOIN entries e ON e.id=u.entry WHERE u.stamp=?').get(x.stamp);
   if(existing){
    const same=existing.revision===1
     ? x.action==='add'&&['title','source','person','priority','due'].every(k=>existing[k]===x[k]?.trim())
     : x.action==='change'&&existing.entry===Number(x.id)&&existing.revision===Number(x.version)+1;
    ensure(same&&existing.kind===kind&&existing.actor===actor&&existing.body===body&&existing.state===x.state,
     'Эта форма уже сохранена. Обновите страницу.',409);
    db.exec('COMMIT');return existing.entry;
   }
   let id=Number(x.id),revision=1;
   if(x.action==='add'){
    ensure(x.state==='open'&&Object.hasOwn(priorities,x.priority));
    const due=field(x.due,10);
    ensure(/^\d{4}-\d{2}-\d{2}$/.test(due)&&Number.isFinite(Date.parse(due))&&new Date(due).toISOString().slice(0,10)===due,'Проверьте дату');
    id=db.prepare('INSERT INTO entries(kind,title,source,person,priority,due) VALUES(?,?,?,?,?,?)')
     .run(kind,field(x.title,150),field(x.source,200),field(x.person,100),x.priority,due).lastInsertRowid;
   }else{
    ensure(x.action==='change'&&Object.hasOwn(categories[kind],x.state)&&Number.isSafeInteger(id)&&id>0);
    const row=db.prepare('SELECT max(u.revision) AS version FROM updates u JOIN entries e ON u.entry=e.id WHERE e.id=? AND e.kind=?').get(id,kind);
    ensure(row.version&&x.version===String(row.version),'Запись изменилась. Обновите страницу.',409);
    revision=row.version+1;
   }
   db.prepare('INSERT INTO updates VALUES(?,?,?,?,?,?,?)').run(x.stamp,id,revision,x.state,body,actor,Date.now());
   db.exec('COMMIT');return id;
  }catch(err){db.exec('ROLLBACK');throw err;}
 }
 function list(kind){
  const entries=db.prepare(`SELECT e.*,u.state,u.revision,u.created FROM entries e JOIN updates u ON u.entry=e.id
    WHERE e.kind=? AND u.revision=(SELECT max(revision) FROM updates WHERE entry=e.id)
    ORDER BY (u.state='done'),e.due,e.id DESC`).all(kind);
  const history=db.prepare('SELECT revision,state,body,actor,created FROM updates WHERE entry=? ORDER BY revision DESC');
  return entries.map(row=>({...row,history:history.all(row.id)}));
 }
 return {write,list,close:()=>db.close()};
}
const select=(name,values,selected)=>`<select name="${name}">${Object.entries(values).map(([value,label])=>`<option value="${value}" ${value===selected?'selected':''}>${label}</option>`).join('')}</select>`;
function journalPage(path,entries,csrf,params){
 const audit=path==='/ops/audit',states=categories[path],today=new Date().toISOString().slice(0,10);
 const state=params.get('status'),query=(params.get('q')||'').slice(0,120);
 const late=x=>x.state!=='done'&&x.due<today;
 const rows=entries.filter(x=>(!state||(state==='late'?late(x):x.state===state))&&
  [x.title,x.source,x.person,...x.history.map(y=>y.body)].some(t=>t.toLowerCase().includes(query.trim().toLowerCase())));
 const hidden=()=>`<input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="stamp" value="${randomUUID()}">`;
 return panel(path,`<p>${audit?'Планируйте внутренние проверки и фиксируйте результаты вручную. Укажите документ или номер решения, на которое опираетесь.':'Собирайте сводки от ответственных за сервисы. Источники и выводы добавляются вручную.'}
 Записи и история видны владельцам портала. Не указывайте пароли и персональные данные.</p>
 <article><h2>Открыто · ${entries.filter(x=>x.state!=='done').length} &nbsp; Просрочено · ${entries.filter(late).length} &nbsp; Завершено · ${entries.filter(x=>x.state==='done').length}</h2>
 <details id="create"><summary>${audit?'Запланировать проверку':'Добавить сводку'}</summary>
 <form method="post" action="${path}">${hidden()}<input type="hidden" name="action" value="add"><input type="hidden" name="state" value="open">
 <label>${audit?'Что проверить':'Тема'}<input required maxlength="150" name="title"></label>
 <label>${audit?'Основание для проверки':'Источник сводки'}<input required maxlength="200" name="source"></label>
 <div class="filters"><label>Ответственная команда<input required name="person" maxlength="100"></label>
 <label>Приоритет${select('priority',priorities,'normal')}</label><label>Срок · UTC<input type="date" required name="due"></label></div>
 <label>${audit?'Критерии и ожидаемый результат':'Краткое содержание и следующие действия'}<textarea name="body" required maxlength="2000"></textarea></label>
 <button>Сохранить</button></form></details></article>
 <form class="filters" method="get" action="${path}">
 <label>Поиск по журналу<input type="search" name="q" maxlength="120" value="${e(query)}"></label>
 <label>Статус${select('status',{'':'Все записи',...states,late:'Просрочено'},state)}</label><button>Применить</button>
 <a href="${path}">Сбросить</a></form>
 <div class="links"><strong>Найдено · ${rows.length}</strong>
 <a href="${path}?format=json">Весь журнал в JSON ↓</a></div>
 ${rows.map(x=>`<article id="record-${x.id}" class="${late(x)?'down':x.state==='done'?'up':'pending'}">
 <div class="links"><strong>№ ${x.id} · ${states[x.state]}</strong>${late(x)?'Просрочено · ':''}До ${e(x.due)} · ${priorities[x.priority]} приоритет</div>
 <h2>${e(x.title)}</h2><p>${e(x.person)} · ${e(x.source)}</p>
 <p class="note">${e(x.history.at(-1).body)}</p>
 ${x.revision>1?`<p class="note"><strong>Последнее изменение</strong><br>${e(x.history[0].body)}</p>`:''}
 <details><summary>История · ${x.revision}</summary>${x.history.map(h=>`<p class="note">${asTime(h.created)} · ${states[h.state]} · ${h.actor}<br>${e(h.body)}</p>`).join('')}</details>
 <details class="change"><summary>Изменить статус или добавить результат</summary>
 <form method="post" action="${path}">${hidden()}<input type="hidden" name="id" value="${x.id}"><input type="hidden" name="version" value="${x.revision}">
 <input type="hidden" name="action" value="change"><label>Статус${select('state',states,x.state)}</label>
 <label>${audit?'Результат и подтверждающие материалы':'Выводы и принятые меры'}<textarea required name="body" maxlength="2000"></textarea></label>
 <button>Записать в журнал</button></form></details></article>`).join('')||'<article>Записей по этим условиям пока нет.</article>'}`);
}
export function createReviews({owners,origin,directory}){
 let db;
 async function route(req,res,url,session){
  const path=url.pathname;
  if(!Object.hasOwn(categories,path))return false;
  const send=(code,body,headers={})=>{
   res.writeHead(code,{'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8',...headers});
   res.end(body);return true;
  };
  try{
   const access=opsAccess(session,owners);
   if(access===303)return send(303,'',{Location:'/login?next='+path});
   ensure(access===200,'Доступ к журналу запрещён',403);
   ensure(['GET','POST'].includes(req.method),'Метод не поддерживается',405);
   if(req.method==='POST'){
    ensure(req.headers.origin===origin&&session.csrf,'Запрос отклонён',403);
    ensure(req.headers['content-type']?.split(';')[0]==='application/x-www-form-urlencoded','Требуется форма',415);
    const parts=[];let size=0;
    for await(const part of req){size+=part.length;ensure(size<=32000,'Слишком большой запрос',413);parts.push(part);}
    const form=new URLSearchParams(Buffer.concat(parts).toString());
    ensure(equal(form.get('csrf'),session.csrf),'Обновите страницу',403);
    for(const key of form.keys())ensure(form.getAll(key).length===1);
    db??=openReviews(directory);
    const id=db.write(path,session.sub,Object.fromEntries(form));
    return send(303,'',{Location:path+'#record-'+id});
   }
   db??=openReviews(directory);
   const entries=db.list(path);
   if(url.searchParams.get('format')==='json')return send(200,JSON.stringify(entries),{
    'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="mango-'+path.split('/').pop()+'.json"'});
   return send(200,journalPage(path,entries,session.csrf,url.searchParams));
  }catch(err){
   return send(err instanceof Problem?err.status:503,panel(path,`<p role="alert">${err instanceof Problem?e(err.message):'Журнал недоступен. Проверьте хранилище.'}</p><a href="${path}">Вернуться к журналу</a>`));
  }
 }
 route.close=()=>db?.close();
 return route;
}
