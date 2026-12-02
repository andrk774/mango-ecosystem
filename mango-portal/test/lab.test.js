import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createLab,validateCommand,validateDevices} from '../src/lab.js';
import {parseDevices,inputArgs} from '../../mango-android-lab/agent.mjs';
class MemoryRedis{
 values=new Map();lists=new Map();
 async get(k){return this.values.get(k)||null;}
 async set(k,v,o={}){if(o.NX&&this.values.has(k))return null;this.values.set(k,v);return 'OK';}
 async del(k){return this.values.delete(k);}
 async incr(k){const v=Number(this.values.get(k)||0)+1;this.values.set(k,String(v));return v;}
 async expire(){return 1;}
 async lLen(k){return (this.lists.get(k)||[]).length;}
 async rPush(k,v){const l=this.lists.get(k)||[];l.push(v);this.lists.set(k,l);}
 async lPush(k,v){const l=this.lists.get(k)||[];l.unshift(v);this.lists.set(k,l);}
 async lPop(k){return (this.lists.get(k)||[]).shift()||null;}
 async lRange(k,a,b){return (this.lists.get(k)||[]).slice(a,b+1);}
 async lTrim(k,a,b){this.lists.set(k,await this.lRange(k,a,b));}
}
test('only bounded input commands reach adb; shell and invalid coordinates are rejected',()=>{
 for(const input of [{serial:'x; id',action:'screen'},{serial:'phone',action:'shell'},{serial:'phone',action:'key',key:26},{serial:'phone',action:'tap',x:2,y:0},{serial:'phone',action:'launch',package:'a.b;whoami'}])assert.throws(()=>validateCommand(input));
 assert.deepEqual(inputArgs({action:'tap',x:1,y:0},1080,2340),['shell','input','tap','1079','0']);
 assert.throws(()=>inputArgs({action:'key',key:'3;id'},1,1));
 assert.equal(validateCommand({serial:'phone',action:'launch',package:'ru.mango.app'}).package,'ru.mango.app');
 assert.deepEqual(parseDevices('List of devices attached\nABC device product:xxx model:Galaxy_S24\nDEF unauthorized\n'),[{serial:'ABC',state:'device',model:'Galaxy S24'},{serial:'DEF',state:'unauthorized',model:'DEF'}]);
 assert.throws(()=>validateDevices([{serial:'ABC',state:'online'}]));
});
test('lab enforces owner session, CSRF, separate agent auth and single nonreplayed lease',async()=>{
 const redis=new MemoryRedis(),token='a'.repeat(48),origin='https://mango.test';
 await redis.set('mango:portal:lab:enabled','true');
 const route=createLab({redis,owners:new Set(['owner']),origin,agentToken:token});
 const server=http.createServer((req,res)=>{const session=req.headers['x-test-user']?{sub:req.headers['x-test-user'],csrf:'csrf'}:null;route(req,res,new URL(req.url,origin),session);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const call=(path,body,headers={})=>fetch(base+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined,redirect:'manual'});
 const owner={'x-test-user':'owner',Origin:origin,'X-CSRF-Token':'csrf'},agent={Authorization:'Bearer '+token};
 try{
  assert.equal((await call('/lab')).status,303);
  assert.equal((await call('/lab/api/status')).status,401);
  assert.equal((await call('/lab/api/status',null,{'x-test-user':'other'})).status,403);
  assert.equal((await call('/lab/api/jobs',{serial:'ABC',action:'screen'},{'x-test-user':'owner'})).status,403);
  assert.equal((await call('/lab/agent/poll',{devices:[]},owner)).status,401);
  assert.equal((await call('/lab/agent/poll',{devices:[]},{...agent,Origin:origin})).status,403);
  assert.equal((await call('/lab/api/jobs',{serial:'ABC',action:'screen'},owner)).status,409);
  await call('/lab/agent/poll',{devices:[{serial:'ABC',state:'device'}]},agent);
  const created=await call('/lab/api/jobs',{serial:'ABC',action:'info'},owner);assert.equal(created.status,202);const {id}=await created.json();
  const poll=await (await call('/lab/agent/poll',{devices:[{serial:'ABC',state:'device'}]},agent)).json();assert.equal(poll.job.id,id);
  assert.equal((await (await call('/lab/agent/poll',{devices:[]},agent)).json()).job,null);
  assert.equal((await call('/lab/agent/result/'+id,{ok:true,text:'Android 16'},agent)).status,200);
  assert.equal((await call('/lab/agent/result/'+id,{ok:true,text:'replay'},agent)).status,409);
  const state=await (await call('/lab/api/status',null,owner)).json();assert.equal(state.jobs[0].result.text,'Android 16');
  const old=validateCommand({serial:'ABC',action:'tap',x:.2,y:.5});old.created=Date.now()-61000;
  await redis.set('mango:portal:lab:job:'+old.id,JSON.stringify(old));await redis.rPush('mango:portal:lab:queue',old.id);
  const expired=await (await call('/lab/agent/poll',{devices:[{serial:'ABC',state:'device'}]},agent)).json();assert.equal(expired.job,null);
  assert.equal(JSON.parse(await redis.get('mango:portal:lab:job:'+old.id)).status,'error');
 }finally{await new Promise(r=>server.close(r));}
});
