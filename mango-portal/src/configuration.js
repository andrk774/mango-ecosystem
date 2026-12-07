import {equal, escape as e} from './security.js';
import {opsAccess} from './ops-access.js';

export const labConfigKey='mango:portal:lab:enabled';
export async function labEnabled(redis){return await redis.get(labConfigKey)==='true';}
export async function labConfiguration(redis,agentToken,now=Date.now()){
  const enabled=await labEnabled(redis),configured=typeof agentToken==='string'&&agentToken.length>=32;
  let report;try{report=JSON.parse(await redis.get('mango:portal:lab:agent')||'null');}catch{}
  const recent=Number.isFinite(report?.at)&&report.at<=now&&now-report.at<15000;
  const online=configured&&recent;
  const devices=online&&Array.isArray(report.devices)?report.devices.filter(d=>d?.state==='device').length:0;
  return {enabled,configured,online,ready:enabled&&online&&devices>0,lastSeen:recent?report.at:null,devices};
}
export function configurationPage(csrf){return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="csrf-token" content="${e(csrf)}"><title>Конфигурация — Mango</title><link rel="stylesheet" href="/configuration.css"><script type="module" src="/configuration.js"></script></head><body>
<header><a class="brand" href="/">🥭 Mango</a><nav aria-label="Навигация"><a href="/">Все сервисы</a><a href="/ops">Мониторинг</a><a href="/admin/configuration" aria-current="page">Конфигурация</a></nav></header>
<main><p class="eyebrow">MANGO ECOSYSTEM · УПРАВЛЕНИЕ</p><h1>Конфигурация</h1><p class="intro">Настройки сервисов и подключения в одном месте.</p>
<section class="lab-card" aria-labelledby="lab-title"><div class="lab-heading"><div><span class="app-icon" aria-hidden="true">⌘</span><h2 id="lab-title">Android-лаборатория</h2><p>Проверяйте приложения на подключённом телефоне.</p></div><span id="lab-state" class="badge" role="status">Проверяем подключение…</span></div>
<form id="lab-form"><label class="switch-row"><span><strong>Включить лабораторию</strong><small>Показывать на главной, когда агент подключён</small></span><input id="lab-enabled" type="checkbox" role="switch" disabled></label>
<dl class="status-grid"><div><dt>Подключение настроено</dt><dd id="configured">Проверяем…</dd></div><div><dt>Агент</dt><dd id="agent">Проверяем…</dd></div><div><dt>Готовых устройств</dt><dd id="devices">—</dd></div></dl>
<p id="lab-hint" class="hint">Ссылка скрыта, пока не подтверждена готовность лаборатории.</p><div class="actions"><button id="save" disabled>Сохранить</button><a class="secondary" href="/lab/guide">Подключить агент</a><a id="open-lab" class="secondary" href="/lab" hidden>Открыть лабораторию →</a></div><p id="notice" role="status" aria-live="polite"></p></form></section>
<section aria-labelledby="services-title"><div class="section-title"><h2 id="services-title">Сервисы экосистемы</h2><p>Настройки открываются в панели выбранного сервиса.</p></div><div class="services">
${[
 ['S','SocialNet','Звонки, почта, ИИ и системные настройки','https://social.mangoecosystem.ru/admin?tab=system'],
 ['M','Mango Messenger','Настройки мессенджера и управление сервисом','https://messenger.mangoecosystem.ru/admin/'],
 ['C','CloudBox','Пользователи, хранилище и настройки облака','https://cloud.mangoecosystem.ru/#/admin'],
 ['ID','Mango ID','Пользователи, роли и безопасность входа','https://id.mangoecosystem.ru/admin/mango-ecosystem/console/'],
 ['↓','Каталог Android','APK-приложения и видимость каталога','/admin/apps'],
 ['◎','Мониторинг','Состояние сервисов и результаты проверок','/ops']
].map(([icon,name,description,url])=>`<a class="service" href="${e(url)}"><span class="app-icon" aria-hidden="true">${e(icon)}</span><h3>${e(name)}</h3><p>${e(description)}</p><span class="service-link">Открыть настройки ↗</span></a>`).join('')}
</div></section></main><footer>Mango Ecosystem · Конфигурация доступна только с правами управления.</footer></body></html>`;}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
export function createConfiguration({redis,owners,origin,agentToken}){
 return async(req,res,url,session)=>{
  if(!['/admin/configuration','/api/configuration/lab'].includes(url.pathname))return false;
  const access=opsAccess(session,owners);
  if(access!==200){
   if(access===303&&url.pathname==='/admin/configuration'){res.writeHead(303,{Location:'/login?next=/admin/configuration'});res.end();}
   else json(res,access===303?401:403,{error:'Доступ только с правами управления Mango'});
   return true;
  }
  if(url.pathname==='/admin/configuration'&&req.method==='GET'){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(configurationPage(session.csrf));return true;
  }
  if(url.pathname==='/api/configuration/lab'&&req.method==='GET'){json(res,200,await labConfiguration(redis,agentToken));return true;}
  if(url.pathname==='/api/configuration/lab'&&req.method==='PUT'){
   if(req.headers.origin!==origin||!equal(req.headers['x-csrf-token'],session.csrf)){json(res,403,{error:'Запрос отклонён'});return true;}
   let value;
   try{
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw Error();
    let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>1024)throw Error();parts.push(chunk);}
    value=JSON.parse(Buffer.concat(parts).toString('utf8'));
    if(typeof value?.enabled!=='boolean'||Object.keys(value).some(k=>k!=='enabled'))throw Error();
   }catch{json(res,400,{error:'Ожидается переключатель включения лаборатории'});return true;}
   // Disabling also discards pending commands so they cannot run after re-enabling.
   await redis.eval("redis.call('SET',KEYS[1],ARGV[1]); if ARGV[1]=='false' then redis.call('DEL',KEYS[2]) end; return 1",{keys:[labConfigKey,'mango:portal:lab:queue'],arguments:[String(value.enabled)]});
   console.info('lab_configuration_changed',JSON.stringify({actor:session.sub,enabled:value.enabled}));
   json(res,200,await labConfiguration(redis,agentToken));return true;
  }
  json(res,405,{error:'Метод не поддерживается'});return true;
 };
}
