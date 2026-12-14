// Local, in-memory, synthetic users. Never binds a public interface.
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import {chromium} from '@playwright/test';
import {createTeam} from '../src/team.js';
let route,origin;
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,origin);
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'");
 if(['/team.css','/team.js','/favicon.svg'].includes(url.pathname)){
  res.setHeader('Content-Type',url.pathname.endsWith('.css')?'text/css':url.pathname.endsWith('.js')?'text/javascript':'image/svg+xml');
  return res.end(readFileSync(new URL('../public'+url.pathname,import.meta.url)));
 }
 const sub=req.headers['x-test-member'];
 if(!await route(req,res,url,sub?{sub,name:sub,csrf:'test-csrf'}:null)){res.writeHead(404);res.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
origin='http://127.0.0.1:'+server.address().port;
route=createTeam(origin,{directory:':memory:',rooms:['Переговорная'],aliases:{alex:'alex',anna:'anna'}});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
try{
 const errors=[];
 const open=async(sub,width)=>{
  const page=await browser.newPage({viewport:{width,height:860},extraHTTPHeaders:{'x-test-member':sub}});
  page.setDefaultTimeout(5000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(origin+'/work');
  await page.waitForSelector('[data-do=compose]');
  return page;
 };
 const click=(p,action)=>p.click('[data-do='+action+']');
 const fill=(p,k,v)=>p.fill('[name='+k+']',v);
 const save=async p=>{await p.click('#submit');await p.waitForSelector('#modal',{state:'hidden'});};
 const fit=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow '+p.url());
 const go=async(p,v,locator)=>{await p.click('a[href="#'+v+'"]');await p.waitForSelector(locator);await fit(p);};
 assert.equal((await fetch(origin+'/work',{redirect:'manual'})).status,303);
 assert.equal((await fetch(origin+'/work/state')).status,401);
 assert.equal((await fetch(origin+'/work/do',{method:'POST',headers:{'x-test-member':'alex',origin}})).status,403);
 const a=await open('alex',390),b=await open('anna',1280);
 const addr=await b.textContent('#addr');
 await fit(a);await click(a,'compose');await fill(a,'to',addr);await fill(a,'subject','Обсуждение');
 await fill(a,'body','Предлагаю обсудить проект. Встреча завтра.');await save(a);
 await b.click('#refresh');await click(b,'letter');await click(b,'reply');
 await fill(b,'body','Подготовлю отчёт.');await save(b);
 await a.click('#refresh');await click(a,'letter');await click(a,'summarize');
 await a.click('#ai [value=local]');await a.waitForSelector('pre');assert.match(await a.textContent('pre'),/отчёт/);await fit(a);
 await go(a,'people','[data-do=invite]');await click(a,'invite');await fill(a,'to',addr);await save(a);
 await b.click('#refresh');await go(b,'people','[data-do=accept]');await click(b,'accept');await b.waitForSelector('[data-do=leave]');
 await go(a,'calendar','[data-do=event]');await click(a,'event');await fill(a,'title','Совещание');
 await a.selectOption('[name=room]','Переговорная');await save(a);await fit(a);
 const download=a.waitForEvent('download');await click(a,'ics');assert.match((await download).suggestedFilename(),/\.ics$/);
 await go(a,'board','#canvas');await click(a,'newcard');await fill(a,'body','Запустить проект');await save(a);
 await a.waitForSelector('.sticky');
 const pos=await a.locator('.sticky').boundingBox();
 await a.mouse.move(pos.x+15,pos.y+15);await a.mouse.down();await a.mouse.move(pos.x+68,pos.y+78);await a.mouse.up();
 await a.getByText('Карточка перемещена').waitFor();
 await b.click('#refresh');await go(b,'board','.sticky');assert.match(await b.textContent('.sticky'),/Запустить/);
 await click(b,'card');await fill(b,'body','Готово');await save(b);
 await a.click('#refresh');await a.locator('.sticky').getByText('Готово').waitFor();
 await click(a,'ideas');await a.waitForSelector('#ai');
 assert.equal(await a.inputValue('#ai [name=body]'),'Готово');
 assert.deepEqual(errors,[]);
 console.log('OK 390/1280 · почта, ответы, приглашение, календарь, .ics, доска, перенос, редактор и выдержка');
}finally{await browser.close();route.close();server.close();}
