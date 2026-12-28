// node test/transfer-review.cjs /directory/containing/footprint.css/and/footprint.js
// Chromium has access only to a synthetic route and API fixtures. No live service calls.
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const input=path.resolve(process.argv[2] || path.join(__dirname,'../public'));
const file=ext=>fs.existsSync(input)&&fs.statSync(input).isDirectory()?path.join(input,'footprint.'+ext):input.replace(/\.(js|css)$/,'')+'.'+ext;
const js=fs.readFileSync(file('js'),'utf8'),css=fs.readFileSync(file('css'),'utf8');
const origin='https://fixture.test',base=origin+'/footprint';
const html=`<!doctype html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow">
<title>Цифровой след · Mango</title><link rel="stylesheet" href="/footprint.css">
<script type="module" src="/footprint.js"></script></head><body>
<main id="footprint" data-csrf="fixture" data-mount="" data-devices="https://id.example.test/account/account-security/device-activity"></main>
<noscript>Для просмотра этого раздела включите JavaScript.</noscript></body></html>`;
const now=Date.now();
const make=(id,risk,reason,other={})=>({id:'e'+id,at:now-60000*id,kind:'login',service:'id',current:false,device:'Fixture test device #'+id,risk,reasons:[reason],ack:false,...other});
const low=make(1,39,'Below threshold'),ack=make(2,100,'Already reviewed',{ack:true});
const high=make(3,75,'Новый вход рядом с тестовым устройством',{current:true});
const edge=make(4,40,'Сигнал на пороге',{service:'antifraud',kind:'alert'});
const initial=[low,ack,high,edge];
const issues=new Set();
function issue(msg){issues.add(msg)}
async function run(browser,width) {
 const isMobile=width<=760;
 const page=await browser.newPage({viewport:{width,height:870},isMobile,hasTouch:isMobile,colorScheme:isMobile?'light':'dark',serviceWorkers:'block'});
 const errors=[],unexpected=[],calls=[];
 let enabled=true,events=initial,truncated=false,status=200;
 page.setDefaultTimeout(4000);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('websocket',ws=>unexpected.push('WS '+ws.url()));
 await page.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url()),p=url.pathname;
   if(url.origin===origin && !url.search && req.method()==='GET'){
     if(p==='/footprint')return route.fulfill({contentType:'text/html',body:html});
     if(p==='/footprint.css')return route.fulfill({contentType:'text/css',body:css});
     if(p==='/footprint.js')return route.fulfill({contentType:'application/javascript',body:js});
     if(p==='/favicon.svg')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg"/>'});
     if(p==='/api/footprint') {
       calls.push({p,status});
       return route.fulfill({status,json:status===200?
         {settings:{enabled,interests:false,location:false,days:30},events:enabled?events:[],now:Date.now(),linked:true,topics:[],truncated}
         :{error:'Не удалось обновить данные'}});
     }
   }
   unexpected.push(req.method()+' '+url.href);
   return route.abort();
 });
 const snap=async label=>{
   if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'portal-'+width+'-'+label+'.png'),fullPage:true});
   const box=await page.evaluate(()=>({
     width:innerWidth,documentWidth:document.documentElement.scrollWidth,
     overflow:[...document.querySelectorAll('header,.navigation nav,.navigation nav a,.transfer-review,.transfer-link,.transfer-status,.panel,.heading')].filter(el=>el.scrollWidth>el.clientWidth+1 || el.getBoundingClientRect().right>innerWidth+1).map(el=>el.className||el.outerHTML.slice(0,100))
   }));
   if(box.width!==width || box.documentWidth>width+1 || box.overflow.length)issue(width+' '+label+' overflow '+JSON.stringify(box));
 };
 const button=name=>page.getByRole('button',{name,exact:true});
 const signal=page.locator('.transfer-status');
 const idle=()=>page.locator('#footprint:not([aria-busy]) .body').waitFor();
 const refreshed=async cb=>{
   const response=page.waitForResponse(r=>r.url()===origin+'/api/footprint');
   await cb();await response;await idle();
 };
 const refresh=()=>refreshed(()=>button('Проверить ещё раз').click());
 const tab=id=>page.locator('nav a[href="#'+id+'"]');
 await page.goto(base+'#transfers');
 await idle();
 await signal.waitFor();
 assert.equal(await tab('transfers').getAttribute('aria-current'),'page');
 assert.match(await signal.textContent(),/Отложите перевод/);
 assert.match(await signal.textContent(),/2.+Новый вход/);
 assert.equal(await page.locator('select').count(),0);
 assert.equal(calls.length,1);
 assert.deepEqual(await page.locator('.transfer-link').evaluateAll(els=>els.map(el=>[el.href,el.rel.includes('noreferrer')])),[
   ['https://social.mangoecosystem.ru/wallet',true],['https://social.mangoecosystem.ru/videos?cinema=1',true]]);
 await snap('risk');
 if(process.env.CHECK_LAYOUT_ONLY){
   await button('Показать предупреждения').click();
   await page.locator('.only-warnings input:checked').waitFor();
   await snap('history');
   await page.close();
   return;
 }
 const callsAtHide=calls.length;
 await button('Скрыть данные').press('Enter');
 await button('Показать данные').waitFor();
 assert.equal(await page.locator('#fp-screen').getAttribute('aria-pressed'),'true');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'fp-screen');
 assert.equal(await page.locator('.record,.transfer-review,.export,.summary,nav').count(),0);
 assert(!((await page.locator('body').textContent()).includes(high.reasons[0])));
 await snap('hidden');
 await button('Показать данные').click();await idle();
 await signal.waitFor();
 if(calls.length===callsAtHide)issue('Reveal on #transfers did not fetch fresh alerts');
 await button('Показать предупреждения').click();
 await page.locator('.only-warnings input:checked').waitFor();
 assert.equal(page.url(),base+'#history');
 assert.equal(await page.locator('.record').count(),2);
 assert.equal(await page.locator('.record .chip').textContent(),'Текущий вход');
 assert.equal(await page.locator('.device-help a').getAttribute('referrerpolicy'),'no-referrer');
 await snap('warning-history');
 await page.locator('select').selectOption('cloudbox');
 events=[low,ack];
 await refreshed(()=>tab('transfers').click());
 assert.match(await signal.textContent(),/Новых предупреждений/);
 assert.equal(await page.locator('.transfer-status.attention').count(),0);
 assert.equal(await button('Показать предупреждения').count(),0);
 await snap('quiet');
 status=503;
 await refresh();
 if(await signal.count() && /Новых предупреждений/.test(await signal.textContent()))issue('HTTP 503 refresh retains old no-warning statement');
 status=200;
 truncated=true;
 await refresh();assert.match(await signal.textContent(),/часть истории/);
 truncated=false;events=[];
 await refresh();assert.match(await signal.textContent(),/нет данных/);
 events=[edge,high];
 await refresh();assert.match(await signal.textContent(),/Новый вход/);
 await button('Показать предупреждения').click();
 await page.locator('.only-warnings input:checked').waitFor();
 assert.equal(await page.locator('select').inputValue(),'');
 assert.equal(await page.locator('.record').count(),2);
 await button('Скрыть данные').click();
 events=[low];
 await page.evaluate(()=>{location.hash='transfers'});
 await page.waitForTimeout(90);
 assert.equal(await page.locator('.transfer-review').count(),0);
 await button('Показать данные').click();
 await idle();
 if(await signal.count() && /Отложите перевод/.test(await signal.textContent()))issue('Navigating to #transfers while hidden displays stale alerts on reveal');
 await page.reload();await idle();
 assert.equal(await button('Скрыть данные').count(),1);
 assert.match(await signal.textContent(),/Новых предупреждений/);
 enabled=false;
 await page.reload();await idle();
 assert.match(await page.locator('.summary').textContent(),/История выключена/);
 await button('Включить историю').waitFor();
 assert.equal(await page.locator('.transfer-status,.export,.record').count(),0);
 await snap('disabled');
 assert.equal(await page.locator('.transfer-link').count(),2);
 enabled=true;
 await page.reload();await idle();
 status=401;
 await button('Проверить ещё раз').click();
 await page.getByText('Проверьте сеанс Mango ID').waitFor();
 assert.equal(await page.locator('.transfer-review,.summary,.record,.export').count(),0);
 assert.deepEqual(await page.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage)]),[[],[]]);
 assert.deepEqual(unexpected,[]);
 assert.deepEqual(errors,[]);
 console.log('PASS',width, 'direct route, active sign-in, ack and threshold, view and service filters, refresh, temp hide, disabled history, 401, links, no unexpected traffic or storage.');
 await page.close();
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{for(const width of (process.env.WIDTHS||"320,1440").split(",").map(Number))await run(browser,width)}finally{await browser.close()}
 for(const msg of issues)console.log('CHECK',msg);
 if(issues.size)process.exitCode=1;
 if(!issues.size)console.log('PASS: no layout or stale-alert concerns');
})().catch(e=>{console.error(e);process.exitCode=1});
