import http from 'node:http';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {page} from '../src/view.js';
import {chromium} from '@playwright/test';
const baseDir=new URL('../',import.meta.url);
const server=http.createServer((req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'");
 const u=new URL(req.url,'http://localhost');
 const assets={'/catalog.js':'text/javascript','/style.css':'text/css','/store.css':'text/css','/store.js':'text/javascript','/favicon.svg':'image/svg+xml'};
 if(assets[u.pathname]){res.setHeader('Content-Type',assets[u.pathname]);res.end(fs.readFileSync(new URL('public'+u.pathname,baseDir)));return}
 res.setHeader('Content-Type',u.pathname==='/style.css'?'text/css':'text/html; charset=utf-8');
 res.end(u.pathname==='/style.css'?fs.readFileSync(new URL('public/style.css',baseDir)):page(u.searchParams.has('signed')?{name:'<Admin & Mango>'}:null,'test-csrf',{path:u.pathname,lang:u.searchParams.get('lang')}));
}).listen(0,'127.0.0.1');
await new Promise(r=>server.once('listening',r));
const browser=await chromium.launch({...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'}),headless:true});
const errors=[];
try{
 for(const width of [320,390,768,1024,1440]){
  const p=await browser.newPage({viewport:{width,height:1000}});
  p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  await p.goto(`http://127.0.0.1:${server.address().port}/`);
  assert.equal(await p.locator('.app-card').count(),3);
  for(const [key,path] of [['social','/'],['messenger','/web/'],['cloud','/']])assert.equal(await p.locator('.app-card.'+key).getAttribute('href'),`https://${key}.mangoecosystem.ru${path}`);
  assert.equal(await p.locator('.hero-actions .button').getAttribute('href'),'/login');
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'overflow '+width);
  const circle=await p.locator('.mango-cube').boundingBox();assert.ok(Math.abs(circle.width-circle.height)<1);
  const before=await p.locator('.satellite.social .float-tile').boundingBox();await p.waitForTimeout(300);const after=await p.locator('.satellite.social .float-tile').boundingBox();assert.ok(Math.abs(before.x-after.x)>0.3,'movement');
  await p.locator('label[for="pause-orbits"]').click();assert.equal(await p.locator('#pause-orbits').isChecked(),true);assert.equal(await p.locator('.satellite').first().evaluate(el=>getComputedStyle(el).animationPlayState),'paused');
  // Freeze at samples spanning a complete orbit: no service tile may be cropped.
  for(const progress of [0,0.25,0.5,0.75]){
   await p.locator('.scene').evaluate((el,f)=>{for(const animation of el.getAnimations({subtree:true})){animation.pause();animation.currentTime=40000*f}},progress);
   const scene=await p.locator('.scene').boundingBox();
   for(const tile of await p.locator('.float-tile').all()){const b=await tile.boundingBox();assert.ok(b.x>=scene.x-1&&b.y>=scene.y-1&&b.x+b.width<=scene.x+scene.width+1&&b.y+b.height<=scene.y+scene.height+1,'cropped tile '+width)}
  }
  await p.emulateMedia({reducedMotion:'reduce'});assert.equal(await p.locator('.satellite').first().evaluate(el=>getComputedStyle(el).animationName),'none');
  await p.locator('summary').first().click();assert.equal(await p.locator('details').first().getAttribute('open'),'');
  if(width===1440||width===390){await p.screenshot({path:new URL(`artifacts/home-${width}.png`,baseDir).pathname.replace(/^\/(\w:)/,'$1'),fullPage:true})}
  await p.goto(`http://127.0.0.1:${server.address().port}/about`);assert.ok(await p.locator('.chapter').count()>3);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await p.close();
 }
 const p=await browser.newPage();await p.goto(`http://127.0.0.1:${server.address().port}/?signed=1&lang=en`);assert.equal(await p.locator('.welcome').textContent(),'Hello, <Admin & Mango>.');assert.equal(await p.locator('input[name=csrf]').getAttribute('value'),'test-csrf');assert.equal(await p.locator('.identity').getAttribute('href'),'https://id.mangoecosystem.ru/realms/mango-ecosystem/account/');assert.deepEqual(errors,[]);console.log('PASS: 5 viewports, service/account links, motion, pause, reduced motion, orbit bounds, help, about, escaped profile and CSRF.');
}finally{await browser.close();server.close()}
