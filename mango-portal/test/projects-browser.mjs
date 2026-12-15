// No live requests or accounts. All hosts are fulfilled locally by Playwright.
import {chromium} from '@playwright/test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {adminDocument,adminOverview,adminMount} from '../src/admin-console.js';
import {teamAdmin} from '../src/team-admin.js';
import {storeAdminPage} from '../src/app-store-view.js';
import {labPage} from '../src/lab-view.js';

const admin='https://id.mangoecosystem.ru'+adminMount;
const mail='https://mangoecosystem.ru/work/admin/mail';
const ai='https://mangoecosystem.ru/work/admin/ai';
const links=[admin+'/', 'https://social.mangoecosystem.ru/admin', 'https://messenger.mangoecosystem.ru/admin/',
 'https://cloud.mangoecosystem.ru/#/admin',admin+'/admin/apps',mail,ai,admin+'/lab'];
const views=new Map([
 [links[0],adminDocument(adminOverview(),'/')],
 [links[4],adminDocument(storeAdminPage('test'),'/admin/apps')],
 [mail,teamAdmin('mail',{accounts:4,total:12,queued:1,delivered:11,failed:0,events:0,cards:0,spaces:2},{},{csrf:'test',policy:{revision:0,perUser:50,cap:50},history:[]})],
 [ai,teamAdmin('ai',{hits:2,users:1},{model:'Test'},{csrf:'test',policy:{revision:1,perUser:20,cap:20,total:200},history:[{changed:1,operator:'abc',per_user:20,total:200}]})],
 [links[7],adminDocument(labPage('test'),'/lab')]
]);
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
try{
 const page=await browser.newPage({locale:'ru-RU',colorScheme:'light'});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url()),path=url.pathname.replace(adminMount,'');
  if(views.has(url.href))return route.fulfill({contentType:'text/html;charset=utf-8',body:views.get(url.href)});
  if(url.hostname==='local.test'&&path==='/')return route.fulfill({contentType:'text/html',
   body:'<script defer src="/projects.js"></script><mango-projects current="cloud"></mango-projects>'});
  if(path==='/ops/dashboard')return route.fulfill({status:401,json:{}});
  if(path==='/api/apps/admin')return route.fulfill({json:{enabled:true,apps:[]}});
  if(path==='/lab/api/status')return route.fulfill({json:{groups:[],jobs:[],admin:true,reservations:[],online:false}});
  if(/^\/[a-z-]+\.(js|css)$/.test(path))return route.fulfill({
   body:readFileSync(new URL('../public'+path,import.meta.url)),contentType:path.endsWith('css')?'text/css':'text/javascript'});
  return route.abort();
 });
 for(const url of views.keys()){
  await page.goto(url);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:880});
   const picker=page.locator('mango-projects');
   await picker.locator('.mp-open').click();
   assert.deepEqual(await picker.locator('a').evaluateAll(nodes=>nodes.map(n=>n.href)),links);
   assert.equal(await picker.locator('a[aria-current]').getAttribute('href'),url);
   assert.ok(await picker.locator('dialog').evaluate(d=>d.scrollWidth<=d.clientWidth+1));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await picker.locator('input').fill('файлы');
   assert.equal(await picker.locator('a:visible').count(),1);
   await picker.locator('input').fill('');
   await page.keyboard.press('Escape');
   await picker.locator('dialog').waitFor({state:'detached'});
  }
 }
 await page.locator('.mp-open').click();
 await page.locator('.mp-list a').filter({hasText:'Mango AI'}).click();
 await page.waitForURL(ai);
 await page.locator('.mp-mode').click();
 await page.reload();
 await page.locator('mango-projects[data-mode=dark]').waitFor();
 await page.goto('https://local.test/');
 await page.locator('.mp-mode').waitFor();
 assert.equal(await page.locator('.mp-open').count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS · все адреса, переход, поиск, Escape, тема и автономный режим');
}finally{await browser.close()}
