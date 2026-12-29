import {antiFraudSignal} from './footprint-antifraud.js';
import {readFileSync} from 'node:fs';
import {equal,escape as esc} from './security.js';
import {validSubject} from './owner-access.js';
import {opsAccess} from './ops-access.js';
import {createFootprint, fail} from './footprint.js';
import {createFootprintIdentity} from './footprint-identity.js';

const personal='/footprint';
const admin='/admin/footprint';
const base='/api/footprint';
const clearAudit=base+'/admin/audit/clear';
const files=new Map(['footprint.js','footprint.css','footprint-admin.js','footprint-admin.css','footprint-links.js',
  'footprint-qr.js','footprint-reader.js','footprint-decoder.js']
  .map(file=>['/'+file, new URL('../public/'+file,import.meta.url)]));
const endpoints=new Map([
  [base,'GET'],[base+'/notice','GET'],[base+'/export','GET'],[base+'/admin','GET'],[base+'/admin/review','POST'],
  [clearAudit,'POST'],
  ...['ack','clear','settings','launch','region','privacy-clear','privacy-review','recovery'].map(action=>[base+'/'+action,'POST'])
]);
function render(admin,csrf,mount,issuer) {
  const devices=admin?'':esc(issuer+'/account/account-security/device-activity');
  const name=admin?'footprint-admin':'footprint';
  const title=admin?'Сигналы безопасности':'Цифровой след';
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>${title} · Mango</title><link rel="stylesheet" href="${esc(mount)}/${name}.css">
<script type="module" src="${esc(mount)}/${name}.js"></script></head><body>
<main id="${name}" data-csrf="${esc(csrf)}" data-mount="${esc(mount)}" data-devices="${devices}"></main>
<noscript>Для просмотра этого раздела включите JavaScript.</noscript></body></html>`;
}
function renderHelp(issuer) {
  const sessions=esc(issuer+'/account/account-security/device-activity');
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Помощь с безопасностью · Mango</title><link rel="stylesheet" href="/footprint.css"></head>
<body class="help-page"><main>
<a class="brand" href="/">Mango</a>
<section class="intro"><h1>Как защитить аккаунт</h1>
<p>Если вы потеряли телефон или заметили чужой вход, откройте Mango ID на другом устройстве. После входа завершите незнакомые сеансы и сеанс потерянного телефона.</p>
<a class="primary" href="${sessions}">Проверить сеансы Mango ID ↗</a></section>
<section class="panel"><h2>Что произошло?</h2>
<details><summary>Просят перевести деньги для разблокировки</summary>
<p>Прекратите разговор. Не переводите деньги и не сообщайте код. Самостоятельно откройте <a href="${esc(issuer+'/account/')}">личный кабинет Mango ID</a> и проверьте, доступен ли вход. Если уже заплатили, позвоните в банк по номеру с карты и сообщите об операции.</p></details>
<details><summary>Потерял телефон</summary>
<p>Завершите его сеанс по кнопке выше. Через оператора заблокируйте SIM-карту. Воспользуйтесь штатным поиском устройства и заблокируйте экран удалённо. Смените пароль с доверенного устройства.</p></details>
<details><summary>Посторонние пишут от моего имени</summary>
<p>С другого устройства смените пароль и завершите чужие сеансы. Предупредите близких по другому каналу. Для SocialNet откройте <a href="https://social.mangoecosystem.ru/support">раздел обращений</a>. Для отправки обращения потребуется вход.</p></details>
<details><summary>Уже сообщил код</summary>
<p>Если это код входа, смените пароль и проверьте сеансы. Если это код платежа, откройте приложение банка, проверьте операции и немедленно обратитесь в банк.</p></details>
</section>
<section class="panel" id="contacts"><h2>Как проверить, кто звонит</h2>
<p>Номер на экране можно подменить. Завершите разговор и откройте нужный сервис сами. Никому не сообщайте пароли и коды из СМС.</p>
<ul><li><a href="${esc(issuer+'/account/')}">Mango ID · управление аккаунтом</a></li>
<li><a href="https://social.mangoecosystem.ru/help">SocialNet · справка</a></li>
<li><a href="https://social.mangoecosystem.ru/support">SocialNet · мои обращения</a></li></ul></section>
</main></body></html>`;
}
async function parse(req) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||'')) fail(415,'Ожидается JSON.');
  let size=0;
  const chunks=[];
  for await (const chunk of req) {
    const b=Buffer.from(chunk);
    size+=b.length;
    if (size>1024) fail(413,'Слишком большой запрос.');
    chunks.push(b);
  }
  let obj;
  try { obj=JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
  if (!obj || typeof obj!=='object' || Array.isArray(obj)) fail(400,'Некорректный запрос.');
  return obj;
}
export function createFootprintRoutes({redis,issuer,send,owners,origin,consoleMode=false,mount='',
  consoleDestination='',signal=antiFraudSignal,identity=createFootprintIdentity({issuer,send})}) {
  const trail=createFootprint({redis,issuer,identity});
  async function route(req,res,url,session) {
    const path=url.pathname;
    const page=path===personal||path===admin;
    const help=path==='/safety'&&!consoleMode;
    if (!page&&!help&&!endpoints.has(path)&&!files.has(path)) return false;
    const answer=(status,body,type='application/json; charset=utf-8')=>{
      res.writeHead(status,{'Content-Type':type,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
        'X-Content-Type-Options':'nosniff','Permissions-Policy':path===personal?'geolocation=(self)':'geolocation=()'});
      res.end(typeof body==='string'?body:JSON.stringify(body));
      return true;
    };
    const redirect=dest=>{res.writeHead(303,{Location:dest,'Cache-Control':'no-store'});res.end();return true;};
    try {
      const staff=path===admin||path===base+'/admin'||path.startsWith(base+'/admin/');
      const method=endpoints.get(path)||'GET';
      if (req.method!==method) {res.setHeader('Allow',method);return answer(405,{error:'Метод не поддерживается.'});}
      if (help) return answer(200,renderHelp(issuer),'text/html; charset=utf-8');
      if (files.has(path)) return answer(200,readFileSync(files.get(path),'utf8'),
        path.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8');
      if (!consoleMode && consoleDestination && staff) {
        if (page) return redirect(consoleDestination+admin);
        return answer(404,{error:'Раздел доступен в центре управления.'});
      }
      if (consoleMode && !staff) return answer(404,{error:'Раздел доступен в личном кабинете.'});
      if (!validSubject(session?.sub)||!session.id||!session.csrf) {
        if (page) return redirect('/login?next='+encodeURIComponent(path));
        return answer(401,{error:'Войдите через Mango ID.'});
      }
      if (staff && opsAccess(session,owners)!==200) fail(403,'Нет доступа к панели безопасности.');
      if (page) return answer(200,render(staff,session.csrf,mount,issuer),'text/html; charset=utf-8');
      if (url.search) fail(400,'Параметры в адресе не поддерживаются.');
      if (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site'])) fail(403,'Недопустимый источник.');
      if (method==='POST' && (req.headers.origin!==origin || !equal(req.headers['x-csrf-token'],session.csrf))) {
        fail(403,'Обновите страницу и повторите действие.');
      }
      const body=method==='POST'?await parse(req):null;
      const scope=staff?'staff':path===base+'/export'?'export':method==='POST'?'write':'read';
      if (!(await trail.allowed(session.sub,scope,scope==='export'?5:60))) fail(429,'Повторите через минуту.');
      if (path===clearAudit) return answer(200,await trail.clearAudit(session,body));
      if (staff) return answer(200,await trail.review(session,body));
      if (path===base+'/notice') return answer(200,await trail.notice(session));
      if (path===base+'/launch') {
        if (Object.keys(body).length!==1||!['id','socialnet','cloudbox','messenger'].includes(body.service))
          fail(422,'Неизвестный сервис.');
        await trail.record(session,'launch',req.headers['user-agent'],body.service);
        return answer(204,'');
      }
      if (method==='POST') return answer(200,await trail.change(session,req.headers['user-agent'],path.slice(base.length+1),body));
      const info=await trail.read(session);
      if (path===base+'/export') res.setHeader('Content-Disposition','attachment; filename="mango-footprint.json"');
      return answer(200,info);
    } catch (err) {
      if (err.publicMessage) return answer(err.status,{error:err.publicMessage});
      return answer(503,{error:'История временно недоступна. Повторите позже.'});
    }
  }
  // Recording must never block logout or prevent the user from signing in.
  async function bounded(work) {
    let timer;
    const timeout=new Promise(resolve=>{timer=setTimeout(resolve,600,null);timer.unref();});
    try { return await Promise.race([work,timeout]); }
    finally { clearTimeout(timer); }
  }
  async function observe(session,action,ua) {
    return bounded(recordSession(session,action,ua));
  }
  async function recordSession(session,action,ua) {
    if (consoleMode||!session?.sub) return;
    try {
      const consent=await trail.record(session,action,ua);
      if (action==='login' && consent && signal) {
        void signal(session).then(result=>risk(session,result)).catch(()=>console.warn('footprint_signal_unavailable'));
      }
    }
    catch { console.warn('footprint_unavailable'); }
  }
  async function risk(session,result) {
    if (consoleMode||!session?.sub) return;
    try { await trail.observeRisk(session,result); }
    catch { console.warn('footprint_signal_unavailable'); }
  }
  async function notice(s) {
    if (consoleMode||!s?.sub) return null;
    try { return await bounded(trail.notice(s)); }
    catch { return null; }
  }
  return {route,observe,risk,notice};
}
