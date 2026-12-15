import {escape as e,equal} from './security.js';
import {opsAccess} from './ops-access.js';
import {doctorPage} from './reviews.js';
import {opsPage} from './ops-view.js';
const key='mango:portal:ops:history-cleared-at';
export function visibleHistory(data,cleared){
 const cutoff=Date.parse(cleared?.at||'');
 const incidents=Array.isArray(data.incidents)?data.incidents:[];
 return {...data,incidents:Number.isFinite(cutoff)?incidents.filter(x=>Date.parse(x.at)>cutoff):incidents,historyClearedAt:Number.isFinite(cutoff)?cleared.at:null};
}
export function clearPage(data,csrf){return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Очистить журнал мониторинга — Mango ID</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/ops.css"></head><body><main><section class="ops-confirm"><p class="ops-kicker">МОНИТОРИНГ</p><h1>Очистить журнал?</h1><p>Из панели будут убраны накопленные события сбоев и восстановления: <strong>${data.incidents.length}</strong>.</p><p>Текущие состояния сервисов и проверки продолжат обновляться. Технические журналы сервера и журнал безопасности Mango ID сохранятся.</p><form method="post" action="/ops/clear"><input type="hidden" name="csrf" value="${e(csrf)}"><input type="hidden" name="confirm" value="clear-ops"><div class="ops-actions"><button class="ops-clear" type="submit">Очистить журнал</button><a class="ops-secondary" href="/ops">Отмена</a></div></form></section></main></body></html>`}
// Only display fields used by the charts. Never send the raw monitoring snapshot.
export function overviewData(data,now){
 const timestamp=Date.parse(data.checkedAt);
 const fresh=Number.isFinite(timestamp)&&timestamp>=now-180000&&timestamp<=now+60000;
 const checks=fresh?Object.entries(data.checks||{}).filter(([,v])=>v&&typeof v.ok==='boolean').map(([name,c])=>({
  name:String(c.title||name).slice(0,96),state:c.ok?'up':c.incident?'down':'pending',
  ms:Number.isFinite(c.ms)&&c.ms>=0?Math.round(c.ms):null
 })):[];
 const events=(data.incidents||[]).filter(x=>Number.isFinite(Date.parse(x?.at)))
  .sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).slice(0,4)
  .map(x=>({at:new Date(x.at).toISOString(),name:String(x.title||'Сервис').slice(0,96),event:String(x.event||'').slice(0,96)}));
 return {checkedAt:Number.isFinite(timestamp)?new Date(timestamp).toISOString():null,checks,events};
}
export function createOps({redis,consoleMode=false,owners,origin,readStatus,now=()=>new Date()}){
 const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(body)};
 const redirect=(res,path)=>{res.writeHead(303,{Location:path});res.end()};
 return async(req,res,url,session)=>{
  const dashboard=consoleMode&&url.pathname==='/ops/dashboard';
  const doctor=url.pathname==='/ops/doctor';
  if(!doctor&&!dashboard&&!['/ops','/ops/clear'].includes(url.pathname))return false;
  if(!['GET','POST'].includes(req.method)||req.method==='POST'&&url.pathname!=='/ops/clear'){res.setHeader('Allow',url.pathname==='/ops/clear'?'GET, POST':'GET');send(res,405,'Метод не поддерживается');return true}
  const access=opsAccess(session,owners);
  if(dashboard&&access!==200){send(res,access===303?401:403,'');return true}
  if(access===303){redirect(res,doctor?'/login?next=/ops/doctor':'/login?next=/ops');return true}if(access!==200){send(res,403,'Доступ к мониторингу запрещён');return true}
  if(req.method==='POST'){
   let text='';for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>8192){send(res,413,'Запрос слишком большой');return true}}
   const form=new URLSearchParams(text);
   if(req.headers.origin!==origin||!equal(form.get('csrf'),session.csrf)||form.get('confirm')!=='clear-ops'){send(res,403,'Запрос отклонён');return true}
   const at=now().toISOString();
   await redis.multi().set(key,JSON.stringify({at})).lPush('mango:portal:ops:clear-audit',JSON.stringify({at,subject:session.sub,action:'clear_monitoring_view'})).lTrim('mango:portal:ops:clear-audit',0,99).exec();
   redirect(res,'/ops');return true;
  }
  let status;try{status=await readStatus()}catch{status={}}
  if(!status||typeof status!=='object')status={};
  let cleared=null;const raw=await redis.get(key);if(raw)try{cleared=JSON.parse(raw)}catch{}
  const data=visibleHistory(status,cleared);
  if(doctor){send(res,200,doctorPage(overviewData(data,now().getTime())));return true;}
  if(dashboard){
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(JSON.stringify(overviewData(data,now().getTime())));return true;
  }
  send(res,200,url.pathname==='/ops/clear'?clearPage(data,session.csrf):opsPage(data));return true;
 }
}
