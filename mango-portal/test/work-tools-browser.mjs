// Isolated test identities and SQLite in memory. No production network access.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {chromium} from '@playwright/test';
import {createTeam} from '../src/team.js';
import {createReviews} from '../src/reviews.js';
import {createOps} from '../src/ops-history.js';
import {mountAdminRequest,adminMount} from '../src/admin-console.js';

let origin,team,reviews,ops;
const session={sub:'test',name:'Тест',csrf:'test-token'};
const server=http.createServer(async(req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'");
 if(req.url.startsWith(adminMount))mountAdminRequest(req,res,{mount:adminMount,origin,publicOrigin:origin});
 const url=new URL(req.url,origin);
 if(/^\/[\w-]+\.(js|css|svg)$/.test(url.pathname)){
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':'image/svg+xml');
  res.writeHead(200);return res.end(readFileSync(new URL('../public'+url.pathname,import.meta.url)));
 }
 for(const route of [team,reviews,ops])if(await route(req,res,url,session))return;
 res.writeHead(404);res.end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
origin='http://127.0.0.1:'+server.address().port;
const config={directory:':memory:',owners:new Set(['test']),origin};
team=createTeam(origin,config);reviews=createReviews(config);
ops=createOps({...config,consoleMode:true,redis:{get:async()=>null},readStatus:()=>({checkedAt:new Date().toISOString(),checks:{test:{ok:true,ms:50}}})});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
try{
 const errors=[];
 const p=await browser.newPage({viewport:{width:390,height:850}});
 p.setDefaultTimeout(20000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await p.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
 const fit=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+p.url());
 const go=async name=>{await p.goto(origin+'/work/'+name);await p.waitForSelector('#tool form');await fit();};
 const download=async selector=>{
  const [file]=await Promise.all([p.waitForEvent('download'),p.click(selector)]);
  return readFileSync(await file.path());
 };
 await go('knowledge');
 await p.fill('[name=title]','Изменения');
 await p.fill('[name=body]','Встреча завтра.\nВстреча завтра.');
 await p.click('#save');await p.waitForSelector('[data-note]');
 await p.reload();await p.click('[data-note]');await p.click('#chain');
 await p.waitForFunction(()=>document.querySelector('#source')?.value.includes('Встреча'));
 await p.click('#run');await p.waitForSelector('#saveResult');
 assert.equal((await download('#saveResult')).toString(),'• Встреча завтра.');
 await p.selectOption('.step select','model');await p.fill('#question','Вывод');
 await p.click('#run');await p.click('dialog [value=cancel]');await p.getByText(/Отправка отменена/).waitFor();
 await go('career');
 await p.fill('#experience','Python Linux');
 await p.fill('#jobs','Вакансия\nPython Linux');await p.click('#resume button.primary');
 await p.getByText('100%').waitFor();assert.equal((await download('#resumeDownload')).toString(),'Python Linux');
 await go('studio');
 await p.fill('#name','Имя Фамилия');
 const png=await download('#export');assert.equal(png.subarray(1,4).toString(),'PNG');
 const load=async()=>{await p.setInputFiles('#file',{name:'test.png',mimeType:'image/png',buffer:png});await p.waitForSelector('#preview:visible');};
 await go('enhance');await load();
 const initial=await p.locator('canvas').evaluate(el=>el.toDataURL());
 await p.click('#auto');const processed=await download('#export');
 assert.equal(processed.subarray(1,4).toString(),'PNG');
 assert.notEqual(await p.locator('canvas').evaluate(el=>el.toDataURL()),initial);
 await p.click('#before');assert.equal(await p.locator('canvas').evaluate(el=>el.toDataURL()),initial);
 await go('vision');await load();assert.equal(JSON.parse((await download('#export')).toString()).sourceSize.width,768);
 for(const path of ['/ops/bulletins','/ops/audit']){
  await p.goto(origin+adminMount+path);
  await p.click('#create summary');
  const fill=(key,value)=>p.fill('#create [name='+key+']',value);
  await fill('title','Внутренний отчёт');await fill('source','Протокол');
  await fill('person','Редакция');await fill('due','2026-12-20');await fill('body','Подписать');
  await fit();await p.click('#create button');await p.click('.change summary');
  await p.selectOption('.change select','done');await p.fill('.change textarea','Подписано');
  await p.click('.change button');await p.locator('article').getByText('История · 2').waitFor();
  assert.equal(JSON.parse((await download('[href$="format=json"]')).toString())[0].state,'done');
  await fit();
 }
 await p.goto(origin+adminMount+'/ops/doctor');await p.getByText('Отклонений в замере нет').waitFor();await fit();
 for(const width of [320,768,1280]){
  await p.setViewportSize({width,height:840});
  for(const tool of ['knowledge','orchestrator','career','studio','vision','enhance'])await go(tool);
 }
 assert.deepEqual(errors,[]);
 console.log('OK · 9 разделов, SQLite, цепочка, отказ от модели, PNG, аналитика и JSON, 320–1280');
}finally{await browser.close();team.close();reviews.close();server.close();}
