import {chromium} from '@playwright/test';
import http from 'node:http';
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync} from 'node:fs';
import {storeBlock} from '../src/app-store-view.js';
let mode='success',requests=0;
const bytes=Buffer.alloc(256*1024,65);
const catalog={enabled:true,apps:[{id:'messenger',title:'Mango Messenger',version:'0.1.0-alpha01',description:'Тестовая версия для Android: чаты, задачи и доски.',size:bytes.length,url:'/demo.apk'}]};
const server=http.createServer((req,res)=>{
 if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end('<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/store.css"><script defer src="/store.js"></script></head><body><main>'+storeBlock(catalog)+'</main></body></html>');}
 if(['/style.css','/store.css','/store.js'].includes(req.url)){res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');return res.end(readFileSync(new URL('../public'+req.url,import.meta.url)));}
 if(req.url==='/demo.apk'){
  requests++;if(mode==='error'){res.writeHead(503);return res.end('Unavailable');}
  res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Length':bytes.length});let offset=0;
  const timer=setInterval(()=>{if(res.destroyed){clearInterval(timer);return;}const next=offset+16*1024;res.write(bytes.subarray(offset,next));offset=next;if(offset===bytes.length){clearInterval(timer);res.end();}},140);
  res.on('close',()=>clearInterval(timer));return;
 }
 res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:'chrome',headless:true});mkdirSync('artifacts/store-animation',{recursive:true});
try{
 for(const width of [390,1440]){
  const p=await browser.newPage({viewport:{width,height:950},acceptDownloads:true}),errors=[];p.on('pageerror',e=>errors.push(e.message));await p.goto(base);
  assert.equal(await p.getByRole('img',{name:'Android',exact:true}).count(),1);
  assert.equal((await p.locator('.store-badge').textContent()).trim(),'');
  await p.locator('#android-apps').screenshot({path:`artifacts/store-animation/android-block-${width}.png`});
  const start=requests,download=p.waitForEvent('download');await p.locator('.store-download').click();
  await p.waitForFunction(()=>{const n=document.querySelector('.store-button-progress').value;return n>15&&n<100;});
  assert.equal(await p.locator('.store-card').getAttribute('data-download'),'downloading');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.notEqual(await p.locator('.store-download-icon').evaluate(el=>getComputedStyle(el,':before').animationName),'none');
  await p.locator('.store-download').evaluate(el=>el.click());assert.equal(requests,start+1,'Double click must not start another download');
  await p.locator('.store-card').screenshot({path:`artifacts/store-animation/progress-${width}.png`});
  const file=await download;assert.equal(await file.failure(),null);assert.deepEqual(readFileSync(await file.path()),bytes);
  await p.waitForFunction(()=>document.querySelector('.store-card').dataset.download==='success');
  assert.equal(await p.locator('.store-download').getAttribute('aria-busy'),'false');
  await p.locator('.store-card').screenshot({path:`artifacts/store-animation/success-${width}.png`});
  await p.locator('.store-download').click();await p.getByRole('button',{name:'Отмена',exact:true}).click();
  await p.waitForFunction(()=>document.querySelector('.store-card').dataset.download==='cancelled');
  assert.equal(await p.locator('.store-button-progress').evaluate(el=>el.value),0);assert.equal(await p.locator('.store-download').evaluate(el=>el===document.activeElement),true);
  mode='error';await p.locator('.store-download').click();await p.waitForFunction(()=>document.querySelector('.store-card').dataset.download==='error');
  assert.equal(await p.getByText('Повторить скачивание',{exact:true}).count(),1);assert.equal(await p.locator('.store-button-progress').evaluate(el=>el.value),0);
  mode='success';await p.emulateMedia({reducedMotion:'reduce'});await p.locator('.store-download').click();await p.waitForFunction(()=>document.querySelector('.store-card').dataset.download==='downloading');
  assert.equal(await p.locator('.store-download-icon').evaluate(el=>getComputedStyle(el,':before').animationName),'none');
  await p.getByRole('button',{name:'Отмена',exact:true}).click();assert.deepEqual(errors,[]);await p.close();
 }
 console.log('Download UI passed: streaming percentage, animation, success bytes, cancellation, error/retry, duplicate click, reduced motion, 390/1440 px');
}finally{await browser.close();await new Promise(r=>server.close(r));}
