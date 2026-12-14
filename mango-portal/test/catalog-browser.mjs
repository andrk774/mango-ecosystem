import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {page} from '../src/view.js';
const server=http.createServer((req,res)=>{
 const u=new URL(req.url,'http://localhost');
 const assets={'/style.css':'text/css','/store.css':'text/css','/catalog.js':'text/javascript','/store.js':'text/javascript','/favicon.svg':'image/svg+xml'};
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'");
 if(assets[u.pathname]){
  res.setHeader('Content-Type',assets[u.pathname]);
  return res.end(fs.readFileSync(new URL('../public'+u.pathname,import.meta.url)));
 }
 res.setHeader('Content-Type','text/html; charset=utf-8');
 res.end(page(null,null,{catalog:{enabled:true,apps:[]},lang:u.searchParams.get('lang')}));
}).listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
try{
 for(const lang of ['ru','en'])for(const width of [320,390,768,1024,1440]){
  const p=await browser.newPage({viewport:{width,height:900}});
  p.setDefaultTimeout(5000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto('http://127.0.0.1:'+server.address().port+'/?lang='+lang+'#products');
  if(process.env.CATALOG_SHOTS&&lang==="ru"&&[390,1440].includes(width)){await p.locator("#products").evaluate(el=>el.scrollIntoView());await p.waitForTimeout(600);await p.screenshot({path:process.env.CATALOG_SHOTS+"/catalog-"+width+".png"});}
  const visible=()=>p.locator('.product-card:visible').count();
  assert.equal(await visible(),42);
  const search=p.locator('.catalog-filter input');
  const totals=()=>p.locator('[data-stage-count]').evaluateAll(nodes=>nodes.map(n=>Number(n.textContent)));
  assert.deepEqual(await totals(),[8,18,11,5]);
  await search.fill(lang==='ru'?'почтовые копии':'email copies');
  assert.equal(await visible(),2);
  assert.deepEqual(await totals(),[1,1,0,0]);
  await search.fill('Mango Vault');
  assert.equal(await visible(),1);
  await p.locator('.catalog-ideas[open] li:visible').filter({hasText:'Mango Vault'}).waitFor();
  await search.fill('xyz-no-result');
  assert.equal(await visible(),0);assert.deepEqual(await totals(),[0,0,0,0]);
  await p.locator('.catalog-filter button').click();
  await p.locator('.product-card:visible').first().waitFor();
  await p.selectOption('[name=stage]','live');assert.equal(await visible(),8);
  assert.deepEqual(await totals(),[8,0,0,0]);
  await p.selectOption('[name=stage]','');
  await p.selectOption('[name=scope]','release');assert.equal(await visible(),5);
  await p.selectOption('[name=scope]','open');assert.equal(await visible(),11);
  await p.selectOption('[name=scope]','ideas');
  assert.equal(await p.locator('.catalog-ideas li:visible').count(),62);
  const messengerIdeas=await p.locator('#product-messenger [data-idea]:visible').allInnerTexts();
  assert.equal(messengerIdeas.length,8);
  assert.ok(messengerIdeas.every(text=>text.trim().length>12));
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await p.selectOption('[name=scope]','idea-module');
  assert.equal(await p.locator('.catalog-ideas li:visible').count(),6);
  await p.locator('#product-socialnet [data-idea=module]').filter({hasText:lang==='ru'?'Шаблоны сообществ':'Community templates'}).waitFor();
  assert.equal(await p.locator('[data-idea=idea]:visible').count(),0);
  assert.deepEqual(errors,[]);
  console.log(lang,width,'OK');
  await p.close();
 }
}finally{await browser.close();server.close()}
