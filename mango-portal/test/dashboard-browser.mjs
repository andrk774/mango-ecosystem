import {chromium} from '@playwright/test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {adminDocument,adminOverview,adminMount as base} from '../src/admin-console.js';
import {overviewData} from '../src/ops-history.js';
import {opsPage} from '../src/ops-view.js';
const origin='https://id.example',id='/admin/mango-ecosystem/console/';
const keycloak=`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/theme/css/mango-admin.css"><link rel="stylesheet" href="/theme/css/mango-account-menu.css"><body class="pf-v5-c-page"><header class="pf-v5-c-masthead" data-testid="page-header"><div class="pf-v5-c-toolbar__content-section"></div></header><main class="pf-v5-c-page__main"><div class="pf-v5-c-page__main-section"><div class="keycloak__dashboard_icon"></div></div></main><script src="/theme/js/mango-admin-v2.js"></script>`;
const checks=Object.fromEntries(['Mango Ecosystem','Mango ID','SocialNet API','Messenger Web','CloudBox Web',...Array.from({length:32},(_,i)=>'Проверка '+i)].map((title,i)=>[i,{title,ok:i!==5&&i!==6,incident:i===5,ms:[68,125,92,44,76][i]}]));
const incidents=['SocialNet API','CloudBox Web','Mango ID','Messenger Web'].map((title,i)=>({title,at:new Date(Date.now()-(i+2)*3600000).toISOString(),event:i%2?'Сбой':'Восстановление'}));
const status={checks,checkedAt:new Date().toISOString(),incidents};
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
try{
 const p=await browser.newPage({colorScheme:'light'});
 p.setDefaultTimeout(6000);
 const errors=[];p.on('pageerror',err=>errors.push(err.message));
 let state=200;
 await p.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin!==origin)return route.abort();
  const path=url.pathname;
  if(path===base+'/ops/dashboard')return route.fulfill({status:state===204?200:state,json:overviewData(state===204?{}:status,Date.now())});
  if([base+'/',base+'/ops',id].includes(path))return route.fulfill({contentType:'text/html;charset=utf-8',
   headers:{'Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'"},
   body:path===id?keycloak:adminDocument(path===base+'/'?adminOverview():opsPage(status),path.slice(base.length))});
  if(path===base+'/favicon.svg')return route.fulfill({path:'public/mango-id.svg'});
  if(path.startsWith('/theme/'))return route.fulfill({body:readFileSync('../mango-id/themes/mango/admin/resources/'+path.slice(7)),contentType:path.endsWith('.css')?'text/css':'text/javascript'});
  if(path.startsWith(base+'/')&&/^[a-z-]+\.(css|js)$/.test(path.slice(base.length+1)))return route.fulfill({path:'public'+path.slice(base.length)});
  return route.abort();
 });
 const size=async(width,height=930)=>{
  await p.setViewportSize({width,height});
  await p.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth);
 };
 const photo=async name=>{if(process.env.DASHBOARD_SHOTS)await p.screenshot({path:process.env.DASHBOARD_SHOTS+'/'+name+'.png',fullPage:true})};
 await p.goto(origin+base+'/');
 await p.locator('.md-metrics').getByText('35',{exact:true}).waitFor();
 assert.equal(await p.locator('.md-bar').count(),5);
 assert.equal(await p.locator('.md-event').count(),4);
 await size(1440);await photo('light');
 await p.getByRole('button',{name:'Свернуть меню'}).click();
 await p.getByRole('button',{name:'Тёмная тема'}).click();
 await p.reload();await p.locator('.md-metrics').getByText('35',{exact:true}).waitFor();
 assert.equal(await p.locator('html').getAttribute('data-mango-theme'),'dark');
 await p.getByRole('button',{name:'Раскрыть меню'}).waitFor();
 await photo('dark');
 for(const width of [1024,801,767,390,320]){await size(width,810);if(width===390)await photo('mobile')}
 await p.getByRole('button',{name:'Светлая тема'}).click();
 state=204;await p.locator('.md-refresh').click();await p.locator('.md-report').filter({hasText:'Нет свежих данных'}).waitFor();
 assert.equal(await p.locator('.md-bar').count(),0);
 state=401;await p.goto(origin+id);await p.locator('.md-signin').waitFor();
 state=200;await p.locator('.md-refresh').click();await p.locator('.md-metrics').getByText('35',{exact:true}).waitFor();
 await size(360);await photo('identity');
 await p.getByRole('button',{name:'Тёмная тема'}).click();
 await p.goto(origin+id+'#/mango-ecosystem/users');await p.locator('.mango-welcome').waitFor({state:'detached'});
 await p.goto(origin+id+'#/mango-ecosystem');await p.locator('.md-metrics').getByText('35',{exact:true}).waitFor();
 assert.equal(await p.locator('.md-metrics').count(),1);
 await p.locator('.md-monitor').click();
 await p.locator('.ops-table').waitFor();await size(390);await photo('ops');
 assert.deepEqual(errors,[]);console.log('PASS · темы, меню, отчёт, 320–1440 px, Keycloak, журнал и повторный вход');
}finally{await browser.close()}
