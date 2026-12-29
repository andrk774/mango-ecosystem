import test from 'node:test';
import assert from 'node:assert/strict';
import {canCreatePasskey, sessionRows, sessionMonitor, endOtherSessions} from '../src/session-monitor.js';

const current = {id:'primary-tab', current:true, started:100};
const known = {id:'earlier', current:false, started:10};
const newcomer = {id:'fresh', current:false, started:150, ipAddress:'192.0.2.14', browser:'ExampleBrowser'};
const devices = (...sessions) => [{os:'SampleOS', sessions}];
const rows = (...sessions) => sessionRows(devices(...sessions),current.id);

test('passkey registration needs a secure, capable browser, including a credentials API',()=>{
  const browser = {isSecureContext:true, PublicKeyCredential:class {}, navigator:{credentials:{create(){}}}};
  assert.equal(canCreatePasskey(browser),true);
  for(const override of [{isSecureContext:false},{PublicKeyCredential:undefined},{navigator:{}}]){
    assert.equal(canCreatePasskey({...browser, ...override}),false);
  }
});

test('alerts recognize new logins, earlier sessions, and explicit review without personal metadata',async()=>{
  const map = new Map();
  const storage = {setItem:(key,value)=>map.set(key,value), getItem:key=>map.get(key)};
  const watch = sessionMonitor('test','example-account',storage);
  assert.deepEqual(await watch.observe(rows(current)),[]);
  assert.deepEqual(await watch.observe(rows(known,current)),[{id:known.id,recent:false}]);
  watch.acknowledge(known.id);
  assert.deepEqual(await watch.observe(rows(known,current,newcomer)),[{id:newcomer.id,recent:true}]);
  const sameTab = sessionMonitor('test','example-account',storage);
  assert.deepEqual(await sameTab.observe(rows(known,current,newcomer)),[{id:newcomer.id,recent:true}]);
  sameTab.acknowledge(newcomer.id);
  assert.deepEqual(await sameTab.observe(rows(known,current,newcomer)),[]);
  assert.deepEqual(await sameTab.observe(rows(current,{...newcomer,started:200})),[{id:newcomer.id,recent:true}]);
  assert.deepEqual(await sessionMonitor('test','other-account',storage).observe(rows(current,newcomer)),[{id:newcomer.id,recent:true}]);
  const persisted = JSON.stringify([...map]);
  assert.doesNotMatch(persisted,/SampleOS|ExampleBrowser|192\.0\.2|account|primary-tab|earlier|fresh/);
});

test('storage disabled still permits review and removes closed sessions from notices',async()=>{
  const blocked = {getItem(){throw Error();},setItem(){throw Error();}};
  const watch = sessionMonitor('test','account',blocked);
  assert.equal((await watch.observe(rows(current,newcomer))).length,1);
  watch.acknowledge(newcomer.id);
  assert.deepEqual(await watch.observe(rows(current,newcomer)),[]);
  assert.deepEqual(await watch.observe(rows(current)),[]);
});

test('sign out others checks the current session again and leaves later arrivals untouched',async()=>{
  const calls=[];
  const api=async(path,options)=>{
    if(!options)return devices(known,current,newcomer);
    calls.push([path,options.method]);
  };
  assert.equal(await endOtherSessions(api,current.id,[current.id,known.id]),1);
  assert.deepEqual(calls,[['sessions/earlier','DELETE']]);
  await assert.rejects(endOtherSessions(api,'not-the-current-id',[known.id]));
  assert.equal(calls.length,1);
});

test('ambiguous current session or malformed API response disables bulk actions',()=>{
  assert.ok(sessionRows(devices(known,newcomer)).every(r=>!r.other));
  assert.ok(sessionRows(devices(current,{...known,current:true},newcomer)).every(r=>!r.other && !r.current));
  assert.throws(()=>sessionRows(devices(current,current)));
  assert.throws(()=>sessionRows(devices({id:null})));
  assert.throws(()=>sessionRows(null));
});

test('a partial failure is visible and does not prevent other confirmed sign outs',async()=>{
  const calls=[];
  const api=async(path,options)=>{
    if(!options)return devices(known,current,newcomer);
    calls.push(path);
    if(path==='sessions/fresh')throw Error('offline');
  };
  await assert.rejects(endOtherSessions(api,current.id,[known.id,newcomer.id]),/Некоторые/);
  assert.deepEqual(calls.sort(),['sessions/earlier','sessions/fresh']);
});
