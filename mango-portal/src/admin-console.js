import {escape as e} from './security.js';

export const adminMount='/admin/mango-ecosystem/console/mango';
const icons={home:'<path d="m3 10 9-7 9 7v11h-6v-7H9v7H3z"/>',settings:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>',apps:'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M10 18h4M10 5h4"/>',pulse:'<path d="M2 12h4l3-8 6 16 3-8h4"/>',users:'<circle cx="9" cy="8" r="4"/><path d="M2 22v-3a7 7 0 0 1 14 0v3M17 4a4 4 0 0 1 0 8M22 22v-3a7 7 0 0 0-3-6"/>',shield:'<path d="m12 2 9 4v6c0 6-9 10-9 10S3 18 3 12V6z"/><path d="m8 12 3 3 5-6"/>'};
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]||icons.settings}</svg>`;
const items=[['/','Обзор','home'],['/admin/configuration','Конфигурация','settings'],['/admin/apps','Приложения Android','apps'],['/ops','Мониторинг','pulse'],['/admin/antivirus','Антивирус','shield']];
export function adminDocument(html,path,{mount=adminMount,publicOrigin='https://mangoecosystem.ru'}={}){
 const main=html.match(/<main(?:\s[^>]*)?>([\s\S]*?)<\/main>/i)?.[1]||'<h1>Страница недоступна</h1>';
 const head=html.match(/<head>([\s\S]*?)<\/head>/i)?.[1]||'';
 const title=items.find(x=>x[0]===path)?.[1]||(path.startsWith('/lab')?'Android-лаборатория':'Управление');
 const prefix=value=>value.startsWith('/')&&!value.startsWith('//')?mount+value:value;
 const localLinks=text=>text.replace(/\b(href|src|action)="(\/[^"\s]*)"/g,(_,a,u)=>`${a}="${e(u.startsWith('/#')?publicOrigin+u:prefix(u))}"`);
 const nav=items.map(([url,label,i])=>`<a href="${mount+url}" ${url===path?'aria-current="page"':''}>${icon(i)}<span>${label}</span></a>`).join('');
 return `<!doctype html><html lang="ru"><head>${localLinks(head).replace(/<link\b[^>]*\brel="(?:shortcut )?icon"[^>]*>/gi,'')}<link rel="icon" type="image/svg+xml" href="${mount}/favicon.svg?v=mango-id-20261203"><meta name="mango-admin-base" content="${e(mount)}"><link rel="stylesheet" href="${mount}/admin-console.css"></head><body class="mango-console">
 <aside class="console-sidebar"><a class="console-brand" href="${mount}/"><span class="console-logo" aria-hidden="true">🥭</span><span>Mango ID<small>Центр управления</small></span></a><nav aria-label="Управление Mango"><p class="console-nav-label">ЭКОСИСТЕМА</p>${nav}<p class="console-nav-label">ДОСТУП И БЕЗОПАСНОСТЬ</p><a href="/admin/mango-ecosystem/console/#/mango-ecosystem/users">${icon('users')}<span>Пользователи</span></a><a href="/admin/mango-ecosystem/console/#/mango-ecosystem/roles">${icon('shield')}<span>Роли</span></a><a href="/admin/mango-ecosystem/console/">${icon('settings')}<span>Настройки Mango ID</span></a></nav><div class="console-sidebar-footer"><span class="console-environment">Mango Ecosystem</span><a href="${e(publicOrigin)}/">Открыть главный сайт</a></div></aside>
 <div class="console-workspace"><header class="console-topbar"><span>Mango ID <span class="console-divider">/</span> <strong>${e(title)}</strong></span><a href="/realms/mango-ecosystem/account/">Мой аккаунт</a></header><main class="console-main">${localLinks(main)}</main><footer class="console-footer">Mango ID · Управление экосистемой</footer></div></body></html>`;
}
export function adminOverview(){return `<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Центр управления — Mango ID</title></head><body><main><section class="console-hero"><div><p class="eyebrow">MANGO · CONTROL CENTER</p><h1>Всё под контролем.</h1><p>Настройки, приложения и состояние сервисов.<br>Одно пространство для всей экосистемы.</p></div><div class="console-orbit" aria-hidden="true"><span>🥭</span></div></section><div class="console-section-heading"><h2>Рабочее пространство</h2><p>Выберите, чем хотите управлять</p></div><div class="console-cards">${[
 ['/admin/configuration','Конфигурация','Подключения, готовность лаборатории и настройки сервисов.','settings','Настроить сервисы'],
 ['/admin/apps','Приложения Android','Загрузка APK, версии и публикация каталога на главной.','apps','Управлять приложениями'],
 ['/ops','Мониторинг','Доступность сервисов, результаты проверок и журнал событий.','pulse','Проверить состояние'],
 ['/admin/antivirus','Антивирус','ClamAV: состояние, обновление баз и параметры проверки файлов.','shield','Открыть ClamAV']
 ].map(([url,label,description,i,action])=>`<a class="console-feature" href="${url}"><span class="console-feature-icon">${icon(i)}</span><h2>${label}</h2><p>${description}</p><span class="console-feature-action">${action}</span></a>`).join('')}</div><section class="console-note">${icon('shield')}<div><h2>Доступ остаётся под вашим контролем</h2><p>Управление доступно только назначенным пользователям. Права проверяются при каждом запросе.</p></div></section></main></body></html>`;}

// A mounted console is a separate OIDC client and session namespace. The
// original request URL is retained for exact authorization-code validation.
export function mountAdminRequest(req,res,{mount,origin,publicOrigin}){
 const incoming=new URL(req.url,origin);
 if(!incoming.pathname.startsWith(mount+'/')&&incoming.pathname!==mount)return false;
 const path=incoming.pathname.slice(mount.length)||'/';
 req.url=path+incoming.search;
 const writeHead=res.writeHead.bind(res),end=res.end.bind(res);
 const location=value=>{
  if(typeof value!=='string')return value;
  if(value.startsWith('/')&&!value.startsWith('//'))return mount+value;
  if(value.startsWith(origin+'/')){
    const target=new URL(value);
    if(target.pathname==='/'||['/admin/configuration','/admin/apps','/admin/antivirus','/ops','/lab','/login','/logout','/auth/'].some(p=>target.pathname===p||target.pathname.startsWith(p+'/')||(p.endsWith('/')&&target.pathname.startsWith(p))))return origin+mount+value.slice(origin.length);
  }
  return value;
 };
 // Delay headers until end for HTML: decorating can change its length.
 let pending;
 res.writeHead=(status,headers)=>{pending=[status,headers];return res;};
 res.end=(chunk,...args)=>{
  if(pending){const [status,headers]=pending;for(const [k,v] of Object.entries(headers||{}))res.setHeader(k,k.toLowerCase()==='location'?location(v):v);res.statusCode=status;}
  if(typeof chunk==='string'&&String(res.getHeader('Content-Type')).startsWith('text/html')&&chunk.includes('<main'))chunk=adminDocument(chunk,path,{mount,publicOrigin});
  if(pending){res.removeHeader('Content-Length');writeHead(res.statusCode);}
  return end(chunk,...args);
 };
 // APK responses stream. Flush any deferred headers before the first write.
 const write=res.write.bind(res);
 res.write=(...args)=>{if(pending){const [s,h]=pending;pending=null;writeHead(s,h);}return write(...args);};
 return true;
}
