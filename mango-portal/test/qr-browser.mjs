import {createServer} from 'node:http';
import {once} from 'node:events';
import {chromium} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createFootprintRoutes} from '../src/footprint-routes.js';

const publicFiles = new Map();
for (const name of ['footprint.js','footprint.css','footprint-qr.js','footprint-reader.js','footprint-decoder.js']){
  publicFiles.set('/'+name,await readFile(new URL('../public/'+name,import.meta.url)));
}
const generator=await readFile(new URL('../../mango-docs/web/static/vendor/qrcode.js',import.meta.url),'utf8');
const logo=await readFile(new URL('../public/favicon.svg',import.meta.url));
const requests=[],errors=[];
const help=createFootprintRoutes({issuer:'https://id.invalid/realms/test',identity:null});
const server=createServer((req,res)=>{
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'");
  res.setHeader('Cache-Control','private, no-store');
  if(req.method==='GET'){
    if(req.url==='/safety')return help.route(req,res,new URL(req.url,origin),null);
    if(req.url==='/footprint'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      return res.end('<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/footprint.css"><main id="footprint"></main><script type="module" src="/footprint.js"></script>');
    }
    if(req.url==='/api/footprint')return res.end(JSON.stringify({now:Date.now(),settings:{enabled:false,days:30},events:[],linked:true}));
    if(publicFiles.has(req.url)){
      res.writeHead(200,{'Content-Type':req.url.endsWith('.js')?'text/javascript':'text/css'});
      return res.end(publicFiles.get(req.url));
    }
    if(['/favicon.ico','/favicon.svg'].includes(req.url)){res.writeHead(200,{'Content-Type':'image/svg+xml'});return res.end(logo)}
  }
  requests.push(req.method+' '+req.url);res.writeHead(404);res.end();
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
try {
  const fixture=await browser.newPage();
  await fixture.addScriptTag({content:generator});
  async function render(symbols,mimeType='image/png'){
    const src=await fixture.evaluate(({symbols,mimeType})=>{
      const canvas=document.createElement('canvas');
      const size=360;
      canvas.width=size*symbols.length;canvas.height=size;
      const context=canvas.getContext('2d');
      context.fillStyle='#fff';context.fillRect(0,0,canvas.width,size);
      symbols.forEach((text,index)=>{
        const qr=qrcode(0,'M');
        qr.addData(text);qr.make();
        const count=qr.getModuleCount(),scale=Math.floor(size/(count+8)),offset=(size-count*scale)/2;
        context.fillStyle='#000';
        for(let r=0;r<count;r++)for(let c=0;c<count;c++){
          if(qr.isDark(r,c))context.fillRect(size*index+offset+c*scale,offset+r*scale,scale,scale);
        }
      });
      return canvas.toDataURL(mimeType).split(',')[1];
    },{symbols,mimeType});
    return {name:mimeType==='image/png'?'sample.png':'sample.jpg',mimeType,buffer:Buffer.from(src,'base64')};
  }
  const two=await render(['WIFI:S:Mango_Guest;T:WPA;P:private-fixture;;','https://demo.invalid/secret?code=private-fixture']);
  const pay=await render(['ST00012|Name=Market|Sum=12000']);
  const sms=await render(['SMSTO:3456:Text'],'image/jpeg');
  for(const width of [340,390,1210]){
    const context=await browser.newContext({viewport:{width,height:892},colorScheme:width===390?'dark':'light'});
    await context.route('**/*',route=>{
      const url=route.request().url();
      if(url.startsWith(origin+'/'))return route.continue();
      requests.push(url);return route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/safety');
    await page.getByText('Просят перевести деньги для разблокировки').click();
    await page.getByText('личный кабинет Mango ID').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.goto(origin+'/footprint#antifraud');
    await page.getByRole('button',{name:'QR-код',exact:true}).click();
    const file=page.locator('.qr-reader input[type=file]'), output=page.locator('.qr-output');
    await file.setInputFiles(two);
    const entries=page.locator('.qr-options button');
    await entries.nth(1).waitFor();
    assert.equal(await entries.count(),2);
    await entries.first().click();
    assert.match(await output.innerText(),/Mango_Guest/);
    assert.doesNotMatch(await output.innerText(),/private-fixture/);
    await entries.nth(1).click();
    assert.match(await output.innerText(),/demo\.invalid/);
    assert.doesNotMatch(await output.innerText(),/private-fixture|secret/);
    assert.equal(await output.locator('a').count(),0);
    await file.setInputFiles(pay);
    await page.getByLabel('Продавец').fill('Other');
    await page.getByLabel('Сумма заказа').fill('125');
    assert.match(await output.innerText(),/120,00 RUB/);
    assert.match(await output.innerText(),/125,00 RUB/);
    assert.match(await output.innerText(),/различаются/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    if(process.env.QR_SHOTS)await page.screenshot({path:process.env.QR_SHOTS+'/check'+width+'.png',fullPage:true});
    await file.setInputFiles(sms);
    await output.getByText('3456',{exact:true}).waitFor();
    assert.doesNotMatch(await output.innerText(),/Text/);
    await output.getByText('Показать текст СМС').click();
    assert.match(await output.innerText(),/Text/);
    await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden});
    assert.equal(await output.innerText(),'');
    const oversized=Buffer.from(pay.buffer);
    oversized.writeUInt32BE(20000,16);
    await file.setInputFiles({...pay,buffer:oversized});
    await page.getByText(/Не удалось прочитать изображение/).waitFor();
    assert.equal(await output.innerText(),'');
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    await context.close();
    console.log('PASS PNG, JPEG, two codes, privacy, payment, SMS, hidden tab and oversized image',width);
  }
}finally{await browser.close();server.close()}
