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
route=createTeam(origin,{directory:':memory:',workspaceUrl:'https://workspace.example.org',bankUrl:'https://bank.example.org',rooms:['Переговорная'],aliases:{alex:'alex',anna:'anna'}});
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
 assert.equal(await a.getAttribute('#bank','href'),'https://bank.example.org');
 await a.locator('#bank').waitFor();
 const addr=await b.textContent('#addr');
 await fit(a);await click(a,'compose');await fill(a,'to',addr);await fill(a,'subject','Обсуждение');
 await fill(a,'body','Предлагаю обсудить проект. Встреча завтра.');await save(a);
 await b.click('#refresh');await click(b,'letter');await click(b,'reply');
 await fill(b,'body','Подготовлю отчёт.');await save(b);
 await a.click('#refresh');await click(a,'letter');await click(a,'summarize');
 const workspace=a.getByRole("link",{name:/Открыть Mango AI Workspace/});
 assert.equal(await workspace.getAttribute("href"),"https://workspace.example.org");
 assert.equal(await workspace.getAttribute("rel"),"noopener noreferrer");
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
 await a.fill('#document','');
 await a.click('#take');
 assert.equal(await a.inputValue('#document'),'Готово');
 for(const source of ['Messenger','SocialNet','CloudBox']){
  await a.locator('.sources label').filter({hasText:source}).click();
  await a.fill('#document','');
  await a.locator('#drop').evaluate((el,name)=>{
   const dataTransfer=new DataTransfer();
   dataTransfer.setData('text/plain',name+' · текст для анализа');
   el.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer}));
  },source);
  assert.equal(await a.inputValue('#document'),source+' · текст для анализа');
  await a.click('#ai [value=local]');
  await a.waitForSelector('pre');
  assert.match(await a.textContent('pre'),new RegExp(source));
  await fit(a);
 }
 await a.locator('.sources label').filter({hasText:'Почта'}).click();
 await a.fill('#document','');
 await a.click('#take');
 await a.waitForFunction(()=>document.querySelector('#document').value.includes('отчёт'));
 // A file replaces the chosen text only after confirmation. Its source remains user-controlled.
 await a.locator('.sources label').filter({hasText:'SocialNet'}).click();
 a.once('dialog',d=>d.accept());
 await a.setInputFiles('#file',{name:'пример.md',mimeType:'text/markdown',buffer:Buffer.from('Готовим встречу.')});
 await a.getByText('пример.md').waitFor();
 assert.equal(await a.inputValue('#document'),'Готовим встречу.');
 assert.equal(await a.locator('[name=source]:checked').inputValue(),'SocialNet');
 await a.setInputFiles('#file',{name:'bad.bin',mimeType:'application/octet-stream',buffer:Buffer.from('abc')});
 assert.equal(await a.inputValue('#document'),'Готовим встречу.');
 await go(a,'people','[data-do=rename]');
 const long='Фестиваль · '+('А'.repeat(58));
 await click(a,'rename');await fill(a,'title',long);await save(a);
 await a.locator('#pickName').filter({hasText:long}).waitFor();
 await b.click('#refresh');await b.locator('#pickName').filter({hasText:long}).waitFor();
 assert.equal(await b.locator('[data-do=rename]').count(),0);
 assert.equal(await b.textContent('.sticky span'),'Готово');
 await go(a,'calendar','[data-do=rename]');
 assert.equal(await a.textContent('.event h2'),'Совещание');
 await a.locator('#space summary').press('ArrowDown');assert.ok(await a.locator('.choices button').first().evaluate(el=>el===document.activeElement));
 await a.keyboard.press('Escape');assert.equal(await a.locator('#space').getAttribute('open'),null);
 await click(a,'rename');await a.keyboard.press('Escape');
 assert.ok((await a.textContent('#pickName')).includes(long));
 await go(a,'board','[data-do=rename]');await click(a,'rename');await fill(a,'title','План запуска');await save(a);
 await go(a,'people','[data-do=invite]');
 await a.locator('.hero [data-do=create]').click();await fill(a,'title','Другой проект');await save(a);
 await a.reload();await a.locator('#pickName').filter({hasText:'Другой проект'}).waitFor();
 await a.click('#space summary');await a.locator('.choices button').filter({hasText:'План запуска'}).click();
 await a.locator('#pickName').filter({hasText:'План запуска'}).waitFor();await fit(a);
 assert.equal(await a.locator('.person').count(),2);
 for(const width of [320,390,768,820,1024,1280,1536]){
  await b.setViewportSize({width,height:850});
  await b.emulateMedia({colorScheme:width===390||width===1024?'dark':'light'});
  for(const [tab,target] of [['people','.members'],['calendar','.calendar'],['ai','#document'],['board','#canvas']]){
   await go(b,tab,target);
   assert.equal(await b.locator('nav a[aria-current]').count(),1);
   if(tab!=='ai'){
    await b.click('#space summary');await fit(b);
    await b.keyboard.press('Escape');
   }
  }
 }
 assert.deepEqual(errors,[]);
 console.log('OK 320–1536 · переименование, выбор, файл, почта, ответы, приглашение, календарь, .ics, доска, перенос, редактор и выдержка');
}finally{await browser.close();route.close();server.close();}
