import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createClient} from 'redis';
import {antiFraudSignal} from '../src/footprint-antifraud.js';
import {createFootprint,deviceLabel} from '../src/footprint.js';
import {createFootprintRoutes} from '../src/footprint-routes.js';
import {day,hash} from '../src/footprint-store.js';
import {loginPath} from '../src/login-path.js';
import {adminMount,mountAdminRequest} from '../src/admin-console.js';

const socket=process.env.MANGO_TEST_REDIS_SOCKET;
const options={skip:!socket && 'Set MANGO_TEST_REDIS_SOCKET to a disposable Redis socket'};
const user={id:'private-session',sub:'subject-A-private',csrf:'first-secret'};
const other={id:'other-session',sub:'subject-B-private',csrf:'other-secret'};
const owner={id:'owner-session',sub:'owner-private',csrf:'owner-secret'};
const windows='Mozilla Windows NT Chrome/102.01 private-ua';
const android='Android 14 Chrome/102.01';
const on={enabled:true,days:30,location:false,interests:false};
const activate=(trail,s=user,settings=on)=>trail.change(s,windows,'settings',settings);

async function fixture(t,custom={}) {
  const redis=createClient({socket:{path:socket,reconnectStrategy:false}});
  await redis.connect();
  t.after(async()=>{await redis.quit();});
  const issuer='https://id.invalid/realms/'+randomUUID();
  return {redis,issuer,trail:createFootprint({redis,issuer,...custom})};
}
test('device labels and login return paths are bounded',()=>{
  assert.equal(deviceLabel(windows),'Windows · Chrome');
  assert.equal(deviceLabel(android),'Android · Chrome');
  assert.equal(deviceLabel('sensitive'),'Устройство не определено');
  assert.equal(loginPath('/admin/footprint'),'/admin/footprint');
  assert.equal(loginPath('/footprint'),'/footprint');
  assert.equal(loginPath('/footprint?next=https://other.invalid'),'/');
});
test('Anti-Fraud uses a Unix socket and pseudonyms only', async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fp-'));
  const file=join(dir,'key'),sock=join(dir,'api.sock');
  await writeFile(file,'test-only-key-'.repeat(4),{mode:0o600});
  let seen;
  const server=createServer(async (req,res)=>{
    let data='';
    for await (const b of req) data+=b;
    seen=JSON.parse(data);
    res.end(JSON.stringify({score:55,reasons:['failed_burst'],secret:'not returned'}));
  });
  server.listen(sock);
  await once(server,'listening');
  t.after(async()=>{server.close();await rm(dir,{recursive:true,force:true});});
  const env={MANGO_VISION_SOCKET:sock,MANGO_VISION_KEY_FILE:file};
  assert.equal(await antiFraudSignal(user,{...env,MANGO_ID_EVENTS:'poll'}),undefined);
  assert.equal(seen,undefined);
  assert.deepEqual(await antiFraudSignal(user,env),{score:55,reasons:['failed_burst']});
  assert.deepEqual(Object.keys(seen).sort(),['actor','event_id','kind','kopecks']);
  assert.match(seen.actor,/^[a-f0-9]{64}$/);
  assert.match(seen.event_id,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(seen).includes(user.sub));
});
test('privacy cleanup scopes to one owner, removes only chosen attributes and respects future consent',options, async t=>{
  const {trail}=await fixture(t);
  const settings={...on,interests:true,location:true};
  const erase=(category,extra={})=>trail.change(user,windows,'privacy-clear',{category,confirm:true,...extra});
  await assert.rejects(erase('region'),{status:409});
  for(const person of [user,other]) {
    await activate(trail,person,settings);
    await trail.change(person,windows,'region',{lat:55,lon:35});
    for(const service of ['cloudbox','messenger'])await trail.record(person,'launch',windows,service);
  }
  for(const args of [['portal'],['region',{confirm:false}],['cloudbox',{sub:other.sub}]])
    await assert.rejects(erase(...args),{status:422});
  const state=await erase('cloudbox');
  assert.equal(state.events.length,3);
  assert.deepEqual(state.topics,[{id:'messenger',label:'Общение',count:1}]);
  assert.ok(state.events.some(e=>e.region));
  const noMap=await erase('region');
  assert.equal(noMap.events.some(e=>e.region),false);
  assert.equal(noMap.settings.location,true);
  assert.deepEqual(noMap.topics,state.topics);
  const untouched=await trail.read(other);
  assert.equal(untouched.topics.length,2);
  assert.ok(untouched.events.some(e=>e.region));
  const checked={sessions:true,sharing:true,history:true};
  const review=(days,changes={})=>trail.change(user,windows,'privacy-review',{days,checked:{...checked,...changes}});
  await assert.rejects(review(30,{sharing:false}),{status:422});
  await assert.rejects(review(10),{status:422});
  const r=await review(90);
  assert.equal(r.review.next-r.review.at,90*86400000);
  assert.deepEqual((await trail.read(user)).review,r.review);
  assert.equal((await trail.read(other)).review,undefined);
  const step=(step,done)=>trail.change(user,windows,'recovery',{step,done});
  await assert.rejects(step('unauthorized',true),{status:422});
  await assert.rejects(step('access',1),{status:422});
  await Promise.all([step('access',true),step('bank',true)]);
  assert.deepEqual((await trail.read({...user,id:'device-two'})).recovery.sort(),['access','bank']);
  assert.equal((await trail.read(other)).recovery,undefined);
  assert.deepEqual((await step('access',false)).recovery,['bank']);
  assert.equal((await trail.change(user,windows,'clear',{confirm:true})).review,undefined);
  assert.equal((await trail.read(user)).recovery,undefined);
});
test('default off, opt-in topics, rounded location, erasure and TTL',options, async t=>{
  const {trail,redis,issuer}=await fixture(t);
  await trail.record(user,'login',windows);
  assert.equal((await trail.read(user)).settings.enabled,false);
  const initial=await activate(trail);
  assert.equal(initial.events.length,1);
  const eventKey='mango:portal:footprint:v1:'+hash(issuer)+':event:'+initial.events[0].id;
  assert.ok(await redis.ttl(eventKey)>29*86400);
  await assert.rejects(trail.change(user,windows,'region',{lat:55,lon:35}),{status:403});
  await trail.record(user,'launch',windows,'messenger');
  assert.deepEqual((await trail.read(user)).topics,[]);
  await activate(trail,user,{...on,days:7,interests:true,location:true});
  assert.ok(await redis.ttl(eventKey)<=7*86400);
  assert.ok(await redis.ttl(eventKey)>6*86400);
  await assert.rejects(trail.change(user,windows,'region',{lat:55.1,lon:35}),{status:422});
  await trail.change(user,windows,'region',{lat:55,lon:35});
  await trail.record(user,'launch',windows,'cloudbox');
  const r=await trail.read(user);
  assert.deepEqual(r.events.find(e=>e.current).region,{lat:55,lon:35});
  assert.deepEqual(r.topics,[{id:'cloudbox',label:'Файлы и документы',count:1}]);
  const raw=await redis.get(eventKey);
  for (const secret of [user.id,user.sub,user.csrf,'private-ua']) assert.ok(!raw.includes(secret));
  await activate(trail);
  assert.ok(!(await redis.get(eventKey)).includes('region'));
  await activate(trail,user,{...on,enabled:false});
  assert.equal(await redis.get(eventKey),null);
  assert.deepEqual((await trail.read(user)).events,[]);
});
test('tenant isolation, minimal reviewed fields, acknowledgement, independent audit',options, async t=>{
  const {trail,redis,issuer}=await fixture(t);
  await activate(trail);
  await trail.record({...user,id:'new'},'login',android);
  assert.deepEqual((await trail.read(other)).events,[]);
  const separate=createFootprint({redis,issuer:issuer+'2'});
  assert.deepEqual((await separate.read(user)).events,[]);
  assert.deepEqual((await separate.review(owner)).alerts,[]);
  const recent=await trail.review(owner);
  assert.equal(recent.alerts.length,1);
  const [summary]=recent.alerts;
  assert.equal(summary.device,undefined);
  assert.equal(summary.risk,40);
  await assert.rejects(trail.review(owner,{id:summary.id,reason:'unbounded'}),{status:422});
  const details=await trail.review(owner,{id:summary.id,reason:'incident'});
  assert.equal(details.alert.device,'Android · Chrome');
  assert.equal(details.audit[0].action,'review');
  assert.equal(details.audit[0].account,summary.account);
  for (const secret of [owner.sub,user.id,user.sub,user.csrf,'region']) assert.ok(!JSON.stringify(details).includes(secret));
  await assert.rejects(trail.change(user,windows,'clear',{}),{status:422});
  await activate(trail,other);
  await assert.rejects(trail.change(other,windows,'ack',{id:summary.id}),{status:404});
  await trail.change(user,windows,'ack',{id:summary.id});
  assert.equal((await trail.notice(user)).unread,0);
  await trail.change(user,windows,'clear',{confirm:true});
  assert.deepEqual((await trail.read(user)).events,[]);
  await assert.rejects(trail.review(owner,{id:summary.id,reason:'support'}),{status:404});
  const after=await trail.review(owner);
  assert.equal(after.alerts.length,0);
  assert.equal(after.audit.filter(e=>e.action==='review').length,1);
});
test('anti-fraud compares only current login and allowlisted reasons',options, async t=>{
  const {trail}=await fixture(t);
  await activate(trail);
  const next={...user,id:'new-session'};
  await trail.record(next,'login',windows);
  const signal={score:55,reasons:['failed_burst','raw detail']};
  await Promise.all([trail.observeRisk(next,signal),trail.observeRisk(next,signal)]);
  const info=await trail.read(user);
  assert.equal(info.events.filter(e=>e.service==='antifraud').length,1);
  assert.ok(!JSON.stringify(info).includes('raw detail'));
  assert.equal((await trail.notice(user)).unread,1);
});
test('concurrent imports, clear boundary and offline fallback',options, async t=>{
  let clock=Date.now(),hold,ready;
  const began=new Promise(resolve=>{ready=resolve;});
  const {trail}=await fixture(t,{now:()=>clock,identity:async()=>{
    ready(); await new Promise(resolve=>{hold=resolve;});
    return {events:[{id:'private',kind:'failed',service:'socialnet',at:clock}],truncated:false};
  }});
  await activate(trail);
  const sync=trail.read(user);
  await began;
  await trail.change(user,'','clear',{confirm:true});
  hold();
  assert.deepEqual((await sync).events,[]);
  const f=await fixture(t,{identity:async()=>{throw new Error('unavailable');}});
  await activate(f.trail);
  const info=await f.trail.read(user);
  assert.equal(info.linked,false);
  assert.equal(info.events.length,1);
});
test('session import filters old data, deduplicates and detects unusual logins',options,async t=>{
  const start=Date.now();
  let clock=start;
  const {trail}=await fixture(t,{now:()=>clock,identity:async()=>({
    events:Array.from({length:8},(_,i)=>({id:'x'+i,kind:i===7?'login':'failed',at:start+i-1,service:'socialnet'}))
  })});
  await activate(trail);
  clock+=100;
  const result=await trail.read(user);
  assert.equal(result.events.length,8);
  assert.ok(result.events[0].risk>=40);
  assert.equal(result.events[0].service,'socialnet');
  clock+=61000;
  assert.equal((await trail.read(user)).events.length,8);
  clock+=day*8;
  await activate(trail,user,{...on,days:7});
  assert.equal((await trail.read(user)).events.length,0);
});
test('real HTTP, mounted console and privacy endpoints',options,async t=>{
  const {redis,issuer}=await fixture(t);
  let current,handler,consoleMode=false;
  const server=createServer(async(req,res)=>{
    if(consoleMode&&!mountAdminRequest(req,res,{mount:adminMount,origin,publicOrigin:origin})) {res.writeHead(404);res.end();return;}
    if(!await handler.route(req,res,new URL(req.url,origin),current)) {res.writeHead(404);res.end();}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+server.address().port;
  let signals=0;
  const init=()=>createFootprintRoutes({redis,origin,issuer,signal:async()=>{signals++;},owners:new Set([owner.sub]),consoleMode,mount:consoleMode?adminMount:'',identity:null});
  handler=init();
  const api='/api/footprint';
  const clearAudit=api+'/admin/audit/clear';
  const call=(path,body,headers={})=>fetch(origin+(consoleMode?adminMount:'')+path,{
    redirect:'manual',method:body?'POST':'GET',body:body&&JSON.stringify(body),
    headers:{origin,'content-type':'application/json','X-CSRF-Token':current?.csrf||'none',...headers}
  });
  assert.equal((await call(api)).status,401);
  assert.equal((await call(clearAudit,{confirm:true})).status,401);
  assert.equal((await call('/footprint')).status,303);
  const help=await call('/safety?test=do-not-echo');
  assert.equal(help.status,200);
  assert.equal(help.headers.get('referrer-policy'),'no-referrer');
  assert.match(help.headers.get('cache-control'),/no-store/);
  const instructions=await help.text();
  assert.ok(instructions.includes(issuer+'/account/account-security/device-activity'));
  assert.doesNotMatch(instructions,/do-not-echo|<script|data-csrf/);
  assert.equal((await call('/safety',{})).status,405);
  current={...user,isOps:true};
  assert.equal((await call(api+'/admin')).status,403);
  assert.equal((await call(clearAudit,{confirm:true})).status,403);
  assert.equal((await call(api+'/settings',on,{origin:'https://other.invalid'})).status,403);
  assert.equal((await call(api+'/settings',on,{'X-CSRF-Token':'wrong'})).status,403);
  assert.equal((await call(api+'/settings',on,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await call(api+'/settings',{...on,sub:'elsewhere'})).status,422);
  assert.equal((await call(api+'/settings',{big:'x'.repeat(1200)})).status,413);
  await handler.observe(user,'login',windows);
  assert.equal(signals,0);
  assert.deepEqual(await (await call(api+'/notice')).json(),{enabled:false,unread:0});
  assert.equal((await call(api+'/settings',on)).status,200);
  assert.equal((await call(api+'/launch',{service:'socialnet',kind:'failed'})).status,422);
  assert.equal((await call(api+'/launch',{service:'socialnet'})).status,204);
  await handler.observe({...user,id:'bravo'},'login',android);
  await handler.observe({...user,id:'bravo'},'login',android);
  assert.equal(signals,1);
  assert.deepEqual(await (await call(api+'/notice')).json(),{enabled:true,unread:1});
  const exportFile=await call(api+'/export');
  assert.match(exportFile.headers.get('cache-control'),/no-store/);
  assert.match(exportFile.headers.get('content-disposition'),/attachment/);
  assert.equal((await exportFile.json()).events.length,3);
  consoleMode=true;
  handler=init();
  assert.equal((await call('/admin/footprint')).status,403);
  current=owner;
  const page=await call('/admin/footprint');
  assert.match(await page.text(),new RegExp('data-mount="'+adminMount+'"'));
  const row=(await (await call(api+'/admin')).json()).alerts[0];
  const review=await call(api+'/admin/review',{id:row.id,reason:'support'});
  assert.equal(review.status,200);
  const {auditVersion:version}=await review.json();
  assert.match(version,/^[a-f0-9]{32}$/);
  const payload={confirm:true,version};
  assert.equal((await call(clearAudit)).status,405);
  assert.equal((await call(clearAudit,payload,{origin:'https://other.invalid'})).status,403);
  assert.equal((await call(clearAudit,payload,{'X-CSRF-Token':'wrong'})).status,403);
  current={...user,isOps:true};
  assert.equal((await call(clearAudit,payload)).status,403);
  current=owner;
  for (const bad of [{version},{confirm:false,version},{confirm:'true',version},
    {confirm:true,version:'*'},{...payload,sub:user.sub}]) {
    assert.equal((await call(clearAudit,bad)).status,422);
  }
  const receipt=await call(clearAudit,payload);
  assert.equal(receipt.status,200);
  assert.match(receipt.headers.get('cache-control'),/no-store/);
  const cleared=await receipt.json();
  assert.deepEqual(cleared.audit,[]);
  assert.equal(cleared.auditVersion,null);
  assert.equal(cleared.lastClear.count,2);
  assert.equal((await call(clearAudit,payload)).status,409);
  const after=await (await call(api+'/admin')).json();
  assert.deepEqual(after.lastClear,cleared.lastClear);
  assert.equal(after.audit.length,1);
  assert.equal(after.audit[0].action,'list');
  assert.equal(after.alerts[0].id,row.id);
  assert.equal((await call(api)).status,404);
});

test('staff journal clear removes only the reviewed issuer records, retaining one minimal receipt',options,async t=>{
  const {trail,redis,issuer}=await fixture(t);
  const second=createFootprint({redis,issuer:issuer+'-second'});
  await activate(trail);
  await trail.record({...user,id:'new'},'login',android);
  const before=await trail.read(user);
  const list=await trail.review(owner);
  assert.equal(list.lastClear,null);
  const reviewed=await trail.review(owner,{id:list.alerts[0].id,reason:'incident'});
  const unrelated=await second.review(owner);
  const key='mango:portal:footprint:v1:'+hash(issuer)+':';
  const ids=JSON.parse(await redis.get(key+'audit'));
  assert.equal(ids.length,2);
  const clear={confirm:true,version:reviewed.auditVersion};
  await assert.rejects(trail.clearAudit(owner,{...clear,version:list.auditVersion}),{status:409});
  await assert.rejects(trail.clearAudit(other,clear),{status:409});
  await assert.rejects(second.clearAudit(owner,clear),{status:409});
  assert.equal(await redis.exists(key+'audit'),1);
  const result=await trail.clearAudit(owner,clear);
  assert.deepEqual(result.lastClear,{actor:reviewed.audit[0].actor,count:2,at:result.now});
  assert.equal(await redis.exists(key+'audit'),0);
  for (const id of ids) assert.equal(await redis.exists(key+'access:'+id),0);
  const ttl=await redis.ttl(key+'last-clear');
  assert.ok(ttl>89*86400 && ttl<=90*86400);
  assert.deepEqual((await trail.read(user)).events,before.events);
  assert.equal((await second.review(owner)).audit.length,unrelated.audit.length+1);
  const next=await trail.review(owner);
  assert.deepEqual(next.lastClear,result.lastClear);
  assert.equal(next.audit.length,1);
  assert.deepEqual(next.alerts,list.alerts);
});

test('two confirmations of one journal snapshot can clear it only once',options,async t=>{
  const {trail}=await fixture(t);
  const snapshot=await trail.review(owner);
  const clear=()=>trail.clearAudit(owner,{confirm:true,version:snapshot.auditVersion});
  const results=await Promise.allSettled([clear(),clear()]);
  assert.deepEqual(results.map(r=>r.reason?.status??200).sort(),[200,409]);
  const fresh=await trail.review(owner);
  await assert.rejects(clear(),{status:409});
  assert.equal((await trail.review(owner)).audit.length,fresh.audit.length+1);
});

test('consent is per launch even when preference changes share a timestamp',options,async t=>{
  const at=Date.now();
  const {trail}=await fixture(t,{now:()=>at});
  await activate(trail);
  assert.equal(await trail.record(user,'launch',windows,'socialnet'),true);
  const settings={...on,interests:true};
  assert.deepEqual((await activate(trail,user,settings)).topics,[]);
  assert.equal(await trail.record(user,'launch',windows,'cloudbox'),true);
  assert.equal(await trail.record(user,'launch',windows,'cloudbox'),false);
  assert.equal((await trail.read(user)).topics.length,1);
  await activate(trail);
  const result=await activate(trail,user,settings);
  assert.equal(result.events.length,3);
  assert.deepEqual(result.topics,[]);
});

test('homepage does not wait for identity, concurrent reads share one sync',options,async t=>{
  let calls=0,release;
  const hold=new Promise(resolve=>{release=resolve;});
  const {trail}=await fixture(t,{identity:async()=>{
    calls++;
    await hold;
    return {events:[]};
  }});
  await activate(trail);
  const summary=await trail.notice(user);
  assert.deepEqual(summary,{enabled:true,unread:0});
  const reads=Promise.all([trail.read(user),trail.read(user)]);
  await trail.notice(user);
  assert.equal(calls,1);
  await trail.change(user,'','clear',{confirm:true});
  release();
  for (const row of await reads) assert.deepEqual(row.events,[]);
});

test('500 events, 100 alerts, user cannot recover earlier entries by extending retention',options,async t=>{
  const start=Date.now();
  let clock=start;
  const {trail}=await fixture(t,{now:()=>clock,identity:async()=>({
    events:Array.from({length:500},(_,i)=>({kind:'failed',at:start+i,id:'item-'+i,service:'id'}))
  })});
  await activate(trail);
  clock+=900;
  const snapshot=await trail.read(user);
  assert.equal(snapshot.events.length,500);
  assert.equal(snapshot.truncated,true);
  assert.equal((await trail.review(owner)).alerts.length,100);
  clock+=8*day;
  await activate(trail,user,{...on,days:7});
  await activate(trail,user,{...on,days:90});
  assert.deepEqual((await trail.read(user)).events,[]);
  assert.deepEqual((await trail.review(owner)).alerts,[]);
});
