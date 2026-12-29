import {open,readdir,rename,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {opsAccess} from './ops-access.js';
import {escape as e,equal} from './security.js';

export const antivirusLimits={max_file_mb:[1,1024],scan_timeout_ms:[5000,180000],max_archive_files:[100,10000],max_recursion:[5,30]};
const recent=status=>Number.isFinite(Date.parse(status?.at))&&Date.now()-Date.parse(status.at)>=0&&Date.now()-Date.parse(status.at)<90000;
export function validateAntivirusCommand(input){
 if(!['update','reload','configure'].includes(input.action)||typeof input.reason!=='string'||input.reason.trim().length<10||input.reason.length>1000)return false;
 if(input.action!=='configure')return true;
 const c=input.config;
 return c&&Number.isSafeInteger(input.revision)&&input.revision>=0&&['official','microsoft'].includes(c.mirror)&&Object.keys(c).length===5&&Object.entries(antivirusLimits).every(([k,[lo,hi]])=>Number.isInteger(c[k])&&c[k]>=lo&&c[k]<=hi);
}
export async function readAntivirusJSON(path){
 const file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{const stat=await file.stat();if(!stat.isFile()||stat.size>65536)throw Error('invalid file');const data=await file.readFile('utf8');if(Buffer.byteLength(data)>65536)throw Error('oversize');return JSON.parse(data)}finally{await file.close()}
}
export const readAntivirusStatus=directory=>readAntivirusJSON(join(directory,'status.json'));
export async function enqueueAntivirus(directory,input,actor){
 if(!validateAntivirusCommand(input))throw Error('invalid command');
 if((await readdir(join(directory,'requests'))).length>=32)throw Error('queue full');
 const id=randomUUID(),temporary=join(directory,'requests',id+'.tmp'),file=await open(temporary,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o640);
 try{await file.writeFile(JSON.stringify({...input,id,actor:String(actor).slice(0,200),requested_at:new Date().toISOString()}));await file.sync();await file.close();await rename(temporary,join(directory,'requests',id+'.json'))}catch(error){await file.close().catch(()=>{});await unlink(temporary).catch(()=>{});throw error}
 return id;
}
const serviceNames={'messenger-api':'Messenger','socialnet-api':'SocialNet','socialnet-worker':'Социальная сеть · фоновая обработка','cloudbox':'CloudBox','portal':'Портал','portal-admin':'Панель управления'};
const states=new Map([['offline','Остановлен'],['network','Проверить сеть'],['check','Проверить настройки'],['required','Обязательная проверка']]);
function monitoring(status,fresh){
 const sig=fresh&&status?.healthy?status.signatures:null;
 const number=value=>Number.isSafeInteger(value)&&value>=0?String(value):'—';
 const age=Number.isSafeInteger(sig?.age_seconds)&&sig.age_seconds>=0?Math.floor(sig.age_seconds/3600)+' ч '+Math.floor(sig.age_seconds/60)%60+' мин':'—';
 const label=new Map([['current','Базы актуальны'],['stale','База старше 48 часов'],['mismatch','Версии различаются']]).get(sig?.state)||'Свежесть не подтверждена';
 const ok=sig?.state==='current'&&sig.matched===true;
 const clients=Object.entries(serviceNames).map(([id,name])=>{
  const state=fresh&&status?.healthy?status.clients?.[id]:null;
  return '<div><dt>'+name+'</dt><dd class="'+(state==='required'?'av-ok':'av-warning')+'">'+(states.get(state)||'Нет данных')+'</dd></div>';
 }).join('');
 return '<section class="lab-card"><div class="av-heading"><h2>Сигнатуры</h2><span class="badge '+(ok?'av-ok':'av-warning')+'">'+label+'</span></div>'+
 '<dl class="status-grid"><div><dt>Загруженная версия</dt><dd>'+number(sig?.loaded)+'</dd></div><div><dt>Версия на диске</dt><dd>'+number(sig?.available)+'</dd></div><div><dt>Возраст выпуска</dt><dd>'+age+'</dd></div></dl>'+
 (sig?.matched===false?'<p class="av-warning">Сканер использует другую версию базы. Проверьте загрузку сигнатур после обновления.</p>':'')+
 '<h2>Подключённые сервисы</h2><p>Показаны режим проверки и подключение к сети ClamAV. Для проверки конкретной загрузки нужен отдельный тест.</p><dl class="status-grid">'+clients+'</dl></section>';
}
export function antivirusPage(status,csrf,{error='',job=null}={}){
 const c=status?.config??{},fresh=recent(status),ready=fresh&&status?.configured;
 const labels={max_file_mb:'Максимальный размер файла, МБ',scan_timeout_ms:'Время сканирования файла, мс',max_archive_files:'Файлов внутри архива',max_recursion:'Глубина вложенных архивов'};
 const reason='<label>Основание действия<textarea name="reason" required minlength="10" maxlength="1000" rows="2" placeholder="Укажите причину, не менее 10 символов"></textarea></label>';
 const hidden=`<input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="revision" value="${e(c.revision??0)}">`;
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClamAV — Mango</title><link rel="stylesheet" href="/configuration.css"><link rel="stylesheet" href="/antivirus.css"></head><body><main class="antivirus-admin"><p class="eyebrow">MANGO · БЕЗОПАСНОСТЬ ФАЙЛОВ</p><h1>Антивирус ClamAV</h1><p class="intro">Общая служба проверки вложений Messenger, SocialNet, CloudBox и портала.</p>
 <section class="lab-card"><div class="av-heading"><h2>Состояние</h2><span class="badge ${fresh&&status?.healthy?'av-ok':'av-warning'}">${!fresh?'Нет свежих данных':status.healthy?'Работает':'Проверка недоступна'}</span></div><dl class="status-grid"><div><dt>Движок и база</dt><dd>${e(status?.version||'Нет данных')}</dd></div><div><dt>Источник обновлений</dt><dd>${c.mirror==='microsoft'?'Microsoft':'Официальный ClamAV'}</dd></div><div><dt>Проверено</dt><dd>${e(status?.at||'Нет данных')}</dd></div></dl><p>Если антивирус недоступен или проверка не завершена, загрузка не публикуется. Содержимое сквозного шифрования серверу недоступно.</p><a class="secondary" href="/admin/antivirus">Обновить состояние</a>${!ready?'<p class="av-warning">Управление станет доступно после подключения серверного агента. Проверка существующих загрузчиков работает независимо.</p>':''}</section>
 ${error?`<p class="av-error" role="alert">${e(error)}</p>`:''}${job?`<section class="lab-card" role="status"><h2>Действие ${e(job.id)}</h2><p>${e(job.message||'Запрос принят. Обновите состояние через несколько секунд.')}</p><a class="secondary" href="/admin/antivirus?job=${encodeURIComponent(job.id)}">Проверить результат</a></section>`:''}
 ${monitoring(status,fresh)}
 <div class="av-columns"><section class="lab-card"><h2>Обновление баз</h2><p>Проверить источник и загрузить доступную подписанную базу. Рабочая база сохраняется при ошибке обновления.</p><form method="post" action="/admin/antivirus">${hidden}<fieldset ${ready?'':'disabled'}>${reason}<div class="actions"><button name="action" value="update">Проверить обновления</button><button name="action" value="reload" class="secondary">Перечитать базы</button></div></fieldset></form></section>
 <section class="lab-card"><h2>Параметры сканирования</h2><form method="post" action="/admin/antivirus">${hidden}<fieldset ${ready?'':'disabled'}><label>Зеркало баз<select name="mirror"><option value="official" ${c.mirror==='official'?'selected':''}>Официальный ClamAV</option><option value="microsoft" ${c.mirror==='microsoft'?'selected':''}>Microsoft — резервный источник</option></select></label>${Object.entries(antivirusLimits).map(([k,[lo,hi]])=>`<label>${labels[k]}<input type="number" name="${k}" min="${lo}" max="${hi}" step="1" required value="${e(c[k]??lo)}"></label>`).join('')}${reason}<p class="hint">Сохранение перезапускает общую службу. Пока она загружает базы, новые загрузки могут временно отклоняться; файлы можно отправить повторно.</p><button name="action" value="configure">Сохранить и перезапустить ClamAV</button></fieldset></form></section></div>
 <section class="lab-card"><h2>Последние действия</h2><ul class="av-history">${(status?.history??[]).slice(-20).reverse().map(x=>`<li><strong>${e(x.action)} · ${e(x.result)}</strong><time>${e(x.at)}</time><p>${e(x.reason)}</p></li>`).join('')||'<li>Действий пока нет.</li>'}</ul></section></main></body></html>`;
}
export function createAntivirusAdmin({owners,origin,directory='/run/mango-antivirus-admin',readStatus=()=>readAntivirusStatus(directory),enqueue=input=>enqueueAntivirus(directory,input.command,input.actor),readResult=id=>readAntivirusJSON(join(directory,'results',id+'.json'))}){
 const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(body)};
 return async(req,res,url,session)=>{
  if(url.pathname!=='/admin/antivirus')return false;
  const access=opsAccess(session,owners);if(access===303){res.writeHead(303,{Location:'/login?next=/admin/antivirus'});res.end();return true}if(access!==200){send(res,403,'Доступ к общей службе разрешён только администраторам экосистемы');return true}
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');send(res,405,'Метод не поддерживается');return true}
  let status=null;try{status=await readStatus()}catch{}
  if(req.method==='POST'){
   let raw='';for await(const chunk of req){raw+=chunk;if(Buffer.byteLength(raw)>8192){send(res,413,'Слишком большой запрос');return true}}
   const form=new URLSearchParams(raw);if(req.headers.origin!==origin||!equal(form.get('csrf'),session.csrf)){send(res,403,'Запрос отклонён');return true}
   if(!status?.configured||!recent(status)){send(res,503,antivirusPage(status,session.csrf,{error:'Серверный агент недоступен. Изменения не применены.'}));return true}
   const command={action:form.get('action'),reason:form.get('reason'),revision:Number(form.get('revision'))};
   if(command.action==='configure')command.config={mirror:form.get('mirror'),...Object.fromEntries(Object.keys(antivirusLimits).map(k=>[k,Number(form.get(k))]))};
   if(!validateAntivirusCommand(command)){send(res,422,antivirusPage(status,session.csrf,{error:'Проверьте диапазоны параметров и укажите причину длиной 10–1000 символов.'}));return true}
   try{const id=await enqueue({command,actor:session.sub});res.writeHead(303,{Location:'/admin/antivirus?job='+id});res.end()}catch{send(res,503,antivirusPage(status,session.csrf,{error:'Не удалось поставить действие в очередь. Настройки не изменены.'}))}return true;
  }
  let job=null;const id=url.searchParams.get('job');if(id&&/^[a-f0-9-]{36}$/.test(id)){try{job={id,...await readResult(id)}}catch{job={id}}}
  send(res,200,antivirusPage(status,session.csrf,{job}));return true;
 }
}
