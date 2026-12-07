import http from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'@playwright/test');
import {labPage} from '../src/lab-view.js';
const server=http.createServer((req,res)=>{
  if(req.url.startsWith('/lab?')||req.url==='/lab'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(labPage('test',req.url.includes('embed')));}
  if(['/lab.css','/lab-client.js'].includes(req.url)){res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');return res.end(readFileSync(new URL('../public'+req.url,import.meta.url)));}
  if(req.url==='/lab/api/status'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({online:true,configured:true,agent:{devices:[{serial:'TEST-DEVICE',state:'device',model:'Galaxy — тест интерфейса'}]},jobs:[]}));}
  res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 mkdirSync('artifacts/lab',{recursive:true});
 for(const embedded of [false,true])for(const width of [390,1000,1440]){const page=await browser.newPage({viewport:{width,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:'+server.address().port+'/lab'+(embedded?'?embed=https://social.test':''));await page.getByRole('button',{name:'Galaxy — тест интерфейса'}).waitFor();if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth))throw Error('Overflow '+width);if(await page.getByRole('button',{name:'Обновить экран'}).isDisabled())throw Error('Device controls disabled');if(embedded&&await page.locator('body>header').isVisible())throw Error('Duplicate navigation');if(errors.length)throw Error(errors.join(';'));await page.screenshot({path:'artifacts/lab/'+(embedded?'embedded-':'')+width+'.png',fullPage:true});await page.close();}
 console.log('Lab UI: standalone and embedded, 390 / 1000 / 1440 widths passed');
}finally{await browser.close();server.close();}
