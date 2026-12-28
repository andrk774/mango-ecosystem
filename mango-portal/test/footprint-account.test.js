import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp, writeFile, unlink, rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createClient} from 'redis';
import {createFootprintIdentity} from '../src/footprint-identity.js';
import {createFootprint} from '../src/footprint.js';
import {footprintStore} from '../src/footprint-store.js';

const socket=process.env.MANGO_TEST_REDIS_SOCKET;
const db={skip:!socket && 'Set MANGO_TEST_REDIS_SOCKET to a disposable Redis socket'};
const user={sub:'person-a',id:'session-a'};
const other={sub:'person-b',id:'session-b'};
const owner={sub:'staff-a',id:'staff-session'};
const settings={enabled:true,days:7,location:false,interests:false};
const ua='Windows Chrome';
const enable=(trail,s=user,location=false)=>trail.change(s,ua,'settings',{...settings,location});
const mark=(trail,s,lat,lon)=>trail.change(s,ua,'region',{lat,lon});
const ack=(trail,s,id)=>trail.change(s,ua,'ack',{id});
const clear=(trail,s)=>trail.change(s,ua,'clear',{confirm:true});
const alertCount=async trail=>(await trail.notice(user)).unread;

async function fixture(t,identity=null) {
  const redis=createClient({socket:{path:socket,reconnectStrategy:false}});
  await redis.connect();
  t.after(()=>redis.quit());
  const issuer='https://id.example.test/realms/'+randomUUID();
  const clock={at:Date.now()};
  const trail=createFootprint({redis,issuer,identity,now:()=>clock.at});
  return {trail,clock,store:footprintStore(redis,issuer),issuer,redis};
}

test('Mango ID uses canonical credential events, explicit grants and a narrow service and scope list',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'footprint-'));
  const file=join(dir,'client');
  await writeFile(file,'synthetic-event-viewer-secret',{mode:0o600});
  t.after(async()=>{await unlink(file);await rmdir(dir);});
  const env={MANGO_FOOTPRINT_EVENT_CLIENT:'reader',MANGO_FOOTPRINT_EVENT_SECRET_FILE:file};
  const time=Date.now();
  const rows=[];
  function add(type,details={},extra={}) {
    const id='fixture-'+rows.length;
    rows.push({type,id,time:time+rows.length,realmId:'example',userId:user.sub,
      clientId:'account-console',details,ipAddress:'192.0.2.6',sessionId:'private-session',...extra});
  }
  add('UPDATE_PROFILE',{updated_first_name:'private-name'});
  add('UPDATE_PROFILE',{updated_email:'private-address'});
  add('VERIFY_EMAIL',{email:'private-address'});
  add('UPDATE_CREDENTIAL',{credential_type:'password',credential_id:'private-key'});
  add('UPDATE_PASSWORD'); // deprecated duplicate
  add('UPDATE_CREDENTIAL',{credential_type:'webauthn',credential_user_label:'private-label'});
  add('REMOVE_CREDENTIAL',{credential_type:'otp'});
  add('REMOVE_TOTP');
  add('GRANT_CONSENT',{granted_client:'mango-bank',scope:'openid email profile email private-scope'});
  add('UPDATE_CONSENT',{granted_client:'socialnet-web',scope:'offline_access phone'});
  add('REVOKE_GRANT',{revoked_client:'cloudbox-web'});
  add('REVOKE_GRANT',{revoked_client:'cloudbox-web',refresh_token_id:'private-token'});
  add('LOGIN',{consent:'consent_granted',scope:'email'},{clientId:'mango-workspace'});
  add('LOGIN',{consent:'persistent_consent'},{clientId:'mango-messenger-web'});
  add('LOGIN',{consent:'no_consent_required'},{clientId:'mango-portal'});
  add('LOGIN',{consent:'consent_granted'},{clientId:'mango-portal'});
  add('LOGOUT',{revoked_client:'mango-bank'});
  add('USER_DISABLED_BY_TEMPORARY_LOCKOUT',{}, {clientId:null});
  add('UPDATE_EMAIL',{}, {userId:other.sub});
  add('UPDATE_CREDENTIAL',{}, {clientId:'unknown'});
  add('GRANT_CONSENT',{granted_client:'unknown'});
  add('UPDATE_CREDENTIAL',{}, {error:'denied'});
  add('USER_DISABLED_BY_PERMANENT_LOCKOUT',{}, {realmId:'other'});
  add('GRANT_CONSENT',{granted_client:'socialnet-web'},{clientId:'unknown'});
  add('LOGIN',{}, {clientId:null});
  add('REGISTER');
  let url;
  const send=async (target,options)=>{
    if (options.method==='POST') return Response.json({access_token:'fixture-token'});
    url=target;
    return Response.json(rows);
  };
  const read=createFootprintIdentity({issuer:'https://id.example.test/realms/example',env,send,now:()=>time+1000});
  const old=await read(user.sub,time);
  const result=await read(user.sub,time,{includeAccount:true});
  const types=url.searchParams.getAll('type');
  for (const type of ['LOGIN','UPDATE_CREDENTIAL','GRANT_CONSENT','UPDATE_PROFILE','REVOKE_GRANT']) {
    assert.ok(types.includes(type));
  }
  assert.equal(url.searchParams.get('user'),user.sub);
  assert.equal(result.truncated,true);
  assert.deepEqual(result.events.map(e=>[e.kind,e.service,e.scopes??[]]),[
    ['security','id',[]],['logout','bank',[]],['permission','portal',[]],
    ['login','messenger',[]],['login','workspace',[]],['permission','workspace',['email']],
    ['permission_revoked','cloudbox',[]],['permission_updated','socialnet',['phone','offline_access']],
    ['permission','bank',['profile','email']],['credential_removed','id',[]],['credential','id',[]],
    ['password','id',[]],['email_verified','id',[]],['email','id',[]],['profile','id',[]]
  ]);
  assert.equal(old.events.find(e=>e.kind==='login').id,result.events.find(e=>e.service==='messenger').id);
  assert.equal(new Set(result.events.map(e=>e.id)).size,result.events.length);
  assert.doesNotMatch(JSON.stringify(result),/private-|fixture-|192\.0\.2|person-a|other/);
  assert.deepEqual(await read(user.sub,time,{includeAccount:true}),result);
});

test('late failures elevate a saved login and subsequent changes exactly once, with no untrusted data',db,async t=>{
  let calls=0;
  const rows=[];
  const {trail,clock,store}=await fixture(t,async (sub,since,opts)=>{
    calls++;
    assert.equal(sub,user.sub);
    assert.equal(opts.includeAccount,true);
    return {events:rows};
  });
  await trail.read(user);
  assert.equal(calls,0);
  await enable(trail);
  const start=clock.at;
  const next={...user,id:'new-session'};
  clock.at+=10_000;
  await trail.record(next,'login',ua);
  assert.deepEqual((await trail.review(owner)).alerts,[]);
  const add=(kind,offset,rest={})=>rows.push({kind,id:'event-'+offset,service:'id',at:start+offset,...rest});
  for (let i=1;i<=3;i++) add('failed',i,{service:'portal'});
  add('password',11_000,{credential_id:'private-id',scopes:['email']});
  add('email',12_000,{details:{updated_email:'private-address'}});
  add('permission',13_000,{service:'workspace',scopes:['profile','private-scope','profile']});
  add('profile',14_000,{service:'other'});
  add('untrusted',15_000,{risk:100});
  clock.at+=6_000;
  const info=await trail.read(next);
  const login=info.events.find(e=>e.kind==='login');
  assert.equal(login.risk,45);
  assert.equal(info.events.find(e=>e.kind==='email').risk,95);
  assert.equal(info.events.find(e=>e.kind==='password').risk,55);
  assert.equal(info.events.find(e=>e.kind==='password').scopes,undefined);
  assert.deepEqual(info.events[0].scopes,['profile']);
  assert.equal(info.events.length,8);
  assert.equal((await trail.review(owner)).alerts.length,4);
  assert.doesNotMatch(JSON.stringify(await store.load(user.sub)),/private-|untrusted/);
  await ack(trail,user,login.id);
  clock.at+=61_000;
  const again=await trail.read(user);
  assert.equal(again.events.length,8);
  assert.ok(again.events.find(e=>e.id===login.id).ack);
  assert.equal(await alertCount(trail),3);
  assert.equal((await trail.review(owner)).alerts.length,4);
});

test('routine profile, password and grant changes stay quiet while removal and lockout are actionable',db,async t=>{
  const rows=[];
  const {trail,clock}=await fixture(t,async()=>({events:rows}));
  await enable(trail);
  for (const kind of ['profile','password','permission_updated','credential_removed','security']) {
    clock.at+=301_000;
    rows.push({id:kind,at:clock.at,service:'id',kind});
  }
  assert.deepEqual((await trail.read(user)).events.map(e=>e.risk),[80,45,0,0,0,0]);
  assert.equal(await alertCount(trail),2);
  await clear(trail,user);
  clock.at+=61_000;
  assert.deepEqual((await trail.read(user)).events,[]);
  assert.deepEqual((await trail.review(owner)).alerts,[]);
});

test('an unknown device is not called new and only a verified anti-fraud warning adds context',db,async t=>{
  const rows=[];
  const {trail,clock}=await fixture(t,async()=>({events:rows}));
  await enable(trail);
  await trail.record({...user,id:'unknown'},'login','unrecognized');
  const next={...user,id:'second'};
  clock.at++;
  await trail.record(next,'login',ua);
  await trail.observeRisk(next,{score:90,reasons:['invented']});
  rows.push({kind:'profile',at:++clock.at,id:'first',service:'id'});
  clock.at++;
  await trail.observeRisk(next,{score:55,reasons:['failed_burst']});
  rows.push({kind:'profile',at:++clock.at,id:'second',service:'id'});
  const events=(await trail.read(user)).events;
  assert.ok(events.filter(e=>e.kind==='login').every(e=>e.risk===0));
  assert.deepEqual(events.filter(e=>e.kind==='profile').map(e=>e.risk),[55,0]);
});

test('region signals are private, acknowledgeable, idempotent and forgotten on location opt-out',db,async t=>{
  const {trail,clock,store}=await fixture(t);
  await enable(trail,user,true);
  await mark(trail,user,55,40);
  const next={...user,id:'second'};
  clock.at+=300_000;
  await trail.record(next,'login',ua);
  assert.equal(await alertCount(trail),0);
  const current=(await mark(trail,next,40,-75)).events.find(e=>e.current);
  assert.equal(current.risk,45);
  assert.equal(await alertCount(trail),1);
  assert.deepEqual((await trail.review(owner)).alerts,[]);
  await assert.rejects(trail.review(owner,{id:current.id,reason:'support'}),{status:404});
  await ack(trail,next,current.id);
  clock.at+=1;
  await mark(trail,next,40,-75);
  assert.equal(await alertCount(trail),0);
  const raw=await store.load(user.sub);
  assert.equal(raw.events.find(e=>e.id===current.id).risk,0);
  const clean=await enable(trail);
  assert.equal(clean.events.find(e=>e.id===current.id).risk,0);
  assert.doesNotMatch(JSON.stringify(await store.load(user.sub)),/region|markedAt|markRead/);
  await assert.rejects(ack(trail,user,current.id),{status:404});
  assert.equal(await alertCount(trail),0);
});

test('distant marks are compared at capture time and near the date line adjacent cells stay quiet',db,async t=>{
  const {trail,clock}=await fixture(t);
  await enable(trail,user,true);
  await mark(trail,user,5,180);
  const second={...user,id:'second'};
  clock.at+=1_000;
  await trail.record(second,'login',ua);
  await mark(trail,second,5,-175);
  const third={...user,id:'third'};
  clock.at+=1_000;
  await trail.record(third,'login',ua);
  clock.at+=7*3_600_000;
  await mark(trail,third,50,15);
  assert.equal(await alertCount(trail),0);
  await mark(trail,third,-30,-120);
  assert.equal(await alertCount(trail),0);
});

test('private region signals cannot change the score, details or read status disclosed to staff',db,async t=>{
  const {trail,clock}=await fixture(t);
  await enable(trail,user,true);
  await mark(trail,user,55,40);
  const next={...user,id:'second'};
  clock.at+=60_000;
  await trail.record(next,'login','Android Firefox');
  const [alert]=(await trail.review(owner)).alerts;
  await ack(trail,next,alert.id);
  const review=async()=>(await trail.review(owner,{id:alert.id,reason:'support'})).alert;
  const initial=await review();
  assert.equal(initial.risk,40);
  assert.equal(initial.ack,true);
  const current=(await mark(trail,next,40,-75)).events.find(e=>e.current);
  assert.equal(current.risk,85);
  assert.equal(current.ack,false);
  assert.equal(await alertCount(trail),1);
  assert.deepEqual(await review(),initial);
  await ack(trail,next,current.id);
  assert.deepEqual(await review(),initial);
  assert.equal(await alertCount(trail),0);
  const cleaned=await enable(trail,next);
  assert.equal(cleaned.events.find(e=>e.current).risk,40);
  assert.equal(cleaned.events.find(e=>e.current).ack,true);
});

test('personal access reports only detail views on the current alias and honors both clears',db,async t=>{
  const {trail,redis,issuer}=await fixture(t);
  const second=createFootprint({redis,issuer:issuer+'-second'});
  for (const s of [user,other]) {
    await enable(trail,s);
    await trail.record({...s,id:'different-device'},'login','Android Firefox');
  }
  await enable(second);
  const [a,b]=await Promise.all([trail.read(user),trail.read(other)]);
  const detail=(snapshot,reason)=>trail.review(owner,{id:snapshot.events.find(e=>e.risk>=40).id,reason});
  await trail.review(owner);
  assert.deepEqual((await trail.read(user)).access,[]);
  const first=await detail(a,'incident');
  await detail(b,'support');
  assert.deepEqual((await trail.read(user)).access,[{at:first.audit[0].at,reason:'incident'}]);
  assert.deepEqual((await second.read(user)).access,[]);
  assert.deepEqual((await clear(trail,user)).access,[]);
  assert.equal((await trail.read(other)).access.length,1);
  const audit=await trail.review(owner);
  assert.equal(audit.audit.filter(e=>e.action==='review').length,2);
  await trail.clearAudit(owner,{version:audit.auditVersion,confirm:true});
  assert.deepEqual((await trail.read(other)).access,[]);
});
