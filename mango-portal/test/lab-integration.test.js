import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createLabIntegration,labParent} from '../src/lab-integration.js';
import {createLab} from '../src/lab.js';

test('only explicitly configured exact HTTPS origins can embed',()=>{
 const allowed='https://social.test';
 assert.equal(labParent(allowed,allowed),allowed);
 for(const value of ['null','*','https://social.test.evil.test','http://social.test','https://social.test/','https://user@social.test','https://social.test?x'])assert.equal(labParent(value,allowed),null);
 assert.equal(labParent(allowed,''),null);
});

test('availability requires owner, enabled lab, configured agent and live authorized device; embedded controls keep CSRF',async()=>{
 const values=new Map(),redis={get:async k=>values.get(k)||null},origin='https://mango.test',parent='https://social.test';
 const options={redis,origin,owners:new Set(['owner']),agentToken:'a'.repeat(48),embedOrigins:parent};
 const integration=createLabIntegration(options),lab=createLab(options);
 const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,origin),session=req.headers['x-test-user']?{sub:req.headers['x-test-user'],csrf:'csrf'}:null;
  if(await integration(req,res,url,session))return;
  if(await lab(req,res,url,session))return;
  res.writeHead(404).end();
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port,query='?parent='+encodeURIComponent(parent);
 const call=(path,user='owner',extra={})=>fetch(base+path,{headers:user?{'x-test-user':user}:{},redirect:'manual',...extra});
 const state=async(user='owner')=>(await call('/lab/integration/status'+query,user)).json();
 const report=devices=>values.set('mango:portal:lab:agent',JSON.stringify({at:Date.now(),devices}));
 try{
  assert.equal((await state()).ready,false);
  values.set('mango:portal:lab:enabled','true');
  report([]);assert.equal((await state()).ready,false);
  report([{serial:'phone',state:'unauthorized'}]);assert.equal((await state()).ready,false);
  report([{serial:'phone',state:'device'}]);assert.deepEqual(await state(),{ready:true,loginRequired:false});
  assert.deepEqual(await state('other'),{ready:false,loginRequired:false});
  assert.deepEqual(await state(''),{ready:false,loginRequired:true});
  const probe=await call('/lab/integration'+query);
  assert.equal(probe.status,200);assert.equal(probe.headers.get('cache-control'),'no-store');
  assert.ok(probe.headers.get('content-security-policy').endsWith('frame-ancestors '+parent));
  assert.equal((await call('/lab/integration?parent=https://evil.test')).status,403);
  assert.equal((await call('/lab/integration/status'+query,'owner',{method:'POST'})).status,403);
  const embedded=await call('/lab?embed='+parent);assert.equal(embedded.status,200);
  assert.ok((await embedded.text()).includes('lab-embedded'));
  assert.ok(embedded.headers.get('content-security-policy').endsWith('frame-ancestors '+parent));
  assert.equal((await call('/lab?embed=https://evil.test')).status,403);
  assert.equal((await call('/lab?embed='+parent,'other')).status,403);
  assert.equal((await call('/lab/api/jobs','owner',{method:'POST',headers:{'x-test-user':'owner',Origin:parent,'X-CSRF-Token':'csrf'}})).status,403);
  values.set('mango:portal:lab:agent',JSON.stringify({at:Date.now()-20000,devices:[{state:'device'}]}));
  assert.equal((await state()).ready,false);assert.equal((await call('/lab?embed='+parent)).status,503);
  report([{state:'device'}]);values.set('mango:portal:lab:enabled','false');assert.equal((await state()).ready,false);
 }finally{await new Promise(r=>server.close(r));}
});
