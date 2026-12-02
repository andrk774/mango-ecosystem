import http from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {configurationPage} from '../src/configuration.js';
let state={enabled:false,configured:true,online:false,ready:false,devices:0},writes=0;
const server=http.createServer((req,res)=>{
 if(req.url==='/admin/configuration'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(configurationPage('test'));}
 if(['/configuration.css','/configuration.js'].includes(req.url)){res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');return res.end(readFileSync(new URL('../public'+req.url,import.meta.url)));}
 if(req.url==='/api/configuration/lab'){
  res.setHeader('Content-Type','application/json');
  if(req.method==='PUT'){let body='';req.on('data',b=>body+=b);req.on('end',()=>{state={...state,enabled:JSON.parse(body).enabled};writes++;res.end(JSON.stringify(state));});return;}
  return res.end(JSON.stringify(state));
 }
 res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 mkdirSync('artifacts/configuration',{recursive:true});
 for(const width of [390,1440]){
  state={enabled:false,configured:true,online:false,ready:false,devices:0};
  const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/admin/configuration');await page.getByText('Выключена',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.locator('#open-lab').isVisible(),false);
  await page.getByRole('switch').check();await page.getByRole('button',{name:'Сохранить',exact:true}).click();await page.getByText('Настройки сохранены.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('switch').isChecked(),true);await page.reload();await page.getByText('Ожидает агента',{exact:true}).waitFor();
  assert.equal(await page.getByRole('switch').isChecked(),true);
  await page.screenshot({path:`artifacts/configuration/${width}.png`,fullPage:true});assert.deepEqual(errors,[]);await page.close();
 }
 assert.equal(writes,2);console.log('Configuration UI: mobile/desktop, save/reload, offline link hidden passed');
}finally{await browser.close();server.close();}
