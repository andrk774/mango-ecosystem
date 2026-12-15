import assert from 'node:assert/strict';
import http from 'node:http';
import {readFileSync,mkdirSync} from 'node:fs';
import {chromium} from '@playwright/test';
import {labPage} from '../src/lab-view.js';

const server=http.createServer((req,res)=>{
  if(req.url==='/lab'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(labPage('test'));}
  if(['/lab.css','/lab-client.js'].includes(req.url)){
    res.setHeader('Content-Type',req.url.endsWith('.css')?'text/css':'text/javascript');
    return res.end(readFileSync(new URL('../public'+req.url,import.meta.url)));
  }
  res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
try{
  mkdirSync('artifacts/lab',{recursive:true});
  for(const width of [320,390,1440]){
    const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],commands=[];
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    const serial='TEST-DEVICE',phone={serial,state:'device',model:'Galaxy · тест интерфейса',role:'operator',control:true,group:''};
    const state={admin:true,revision:0,groups:[],reservations:[],online:true,configured:true,agent:{devices:[phone],verifyLaunch:true,live:true,version:'2'},jobs:[]};
    const jpeg=await page.evaluate(()=>document.createElement('canvas').toDataURL('image/jpeg').split(',')[1]);
    let frame=0;
    await page.route('**/lab/api/**',async r=>{
      const req=r.request(),path=new URL(req.url()).pathname.split('/').pop();
      const data=req.method()==='POST'?req.postDataJSON():null;
      if(path==='status')return r.fulfill({json:state});
      if(path==='projects'){
        state.groups=[{...data,id:'demo'}];state.revision++;phone.group='demo';
      }
      if(path==='reserve')state.reservations=[{...data,mine:true,id:'slot'}];
      if(path==='cancel')state.reservations=[];
      if(path==='jobs')commands.push(data);
      if(path==='frame'){
        if(frame++)return r.fulfill({status:503});
        return r.fulfill({headers:{'X-Frame-Id':'frame1'},contentType:'image/jpeg',body:Buffer.from(jpeg,'base64')});
      }
      return r.fulfill({json:{id:'demo'}});
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/lab');
    await page.locator('.device').waitFor();
    const checkWidth=async()=>assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow '+width);
    await checkWidth();
    assert(await page.locator('#capture').isEnabled());
    await page.locator('#verify-launch').click();
    await page.waitForFunction(()=>document.querySelector('#connection').className==='online');
    assert(commands.some(c=>c.action==='verifyLaunch'&&c.package==='com.socialnet.mobile'));
    await page.locator('#checklist select').first().selectOption('passed');
    await page.locator('#project').selectOption('Mango Messenger');
    assert.equal(await page.locator('#checklist select').first().inputValue(),'not_tested');
    await page.locator('#project').selectOption('SocialNet');
    const download=page.waitForEvent('download');
    await page.locator('#report').click();
    const report=JSON.parse(readFileSync(await (await download).path(),'utf8'));
    assert.equal(report.serial,serial);assert.equal(report.manualChecks['Вход с Mango ID'],'passed');
    assert.deepEqual(report.launchTests,[]);
    await page.locator('#manage').click();
    await page.locator('#project-name').fill('SocialNet');
    await page.locator('#assign input').check();
    await page.locator('#add-member').click();
    await page.locator('.member input').fill('demo-subject');
    assert(await page.locator('#editor').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
    await page.locator('#project-form [type=submit]').click();
    await page.locator('#group-filter').selectOption('demo');
    assert.equal(state.groups[0].members[0].role,'observer');
    await page.locator('#reserve button').click();
    await page.locator('.booking-item').waitFor();
    page.on('dialog',dialog=>dialog.accept());
    await page.locator('.booking-item button').click();
    await page.locator('.booking-item').waitFor({state:'detached'});
    await page.locator('#log-package').fill('com.socialnet.mobile');
    await page.locator('[data-action=logs]').click();
    await page.waitForFunction(()=>document.querySelector('#connection').className==='online');
    assert(commands.some(c=>c.package==='com.socialnet.mobile'&&c.action==='logs'));
    if(width===390){
      await page.locator('#live').check();
      await page.getByText('● В эфире').waitFor();
      await page.getByText('Снимки · повтор через 20 с').waitFor();
      await page.locator('#live').uncheck();
      assert(commands.some(c=>c.action==='screen'));
      state.admin=false;phone.role='observer';phone.control=false;
      await page.locator('#role').getByText('Наблюдатель').waitFor();
      assert(await page.locator('#install').isDisabled());
      assert(await page.locator('#verify-launch').isDisabled());
      assert(await page.locator('#manage').isHidden());
    }
    await checkWidth();assert.deepEqual(errors,[]);
    await page.screenshot({path:'artifacts/lab/'+width+'.png',fullPage:true});
    await page.close();
  }
  console.log('Lab UI with simulated API: 320, 390 and 1440 widths passed');
}finally{await browser.close();server.close();}
