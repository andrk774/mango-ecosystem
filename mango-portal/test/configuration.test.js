import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createConfiguration,labConfiguration,labConfigKey} from '../src/configuration.js';
import {createLab} from '../src/lab.js';
import {page} from '../src/view.js';

class Redis{
 data=new Map();queues=new Map();
 async get(k){return this.data.get(k)??null;}
 async set(k,v){this.data.set(k,v);return 'OK';}
 async incr(){return 1;}
 async expire(){}
 async eval(_,options){await this.set(options.keys[0],options.arguments[0]);if(options.arguments[0]==='false')this.queues.delete(options.keys[1]);return 1;}
}
test('lab visibility requires opt-in, configured secret and recent nonfuture heartbeat',async()=>{
 const redis=new Redis(),token='a'.repeat(48),now=100000;
 assert.equal((await labConfiguration(redis,token,now)).ready,false);
 await redis.set('mango:portal:lab:agent',JSON.stringify({at:now,devices:[{state:'device'},{state:'unauthorized'}]}));
 assert.equal((await labConfiguration(redis,token,now)).ready,false);
 await redis.set(labConfigKey,'true');
 assert.equal((await labConfiguration(redis,token,now)).ready,true);
 assert.equal((await labConfiguration(redis,token,now)).devices,1);
 for(const devices of [[],[{state:'unauthorized'}],[{state:'offline'}]]){
  await redis.set('mango:portal:lab:agent',JSON.stringify({at:now,devices}));
  const state=await labConfiguration(redis,token,now);
  assert.equal(state.online,true);
  assert.equal(state.ready,false);
  assert.equal(state.devices,0);
 }
 await redis.set('mango:portal:lab:agent',JSON.stringify({at:now,devices:[{state:'device'}]}));
 assert.equal((await labConfiguration(redis,'',now)).ready,false);
 assert.equal((await labConfiguration(redis,token,now+15000)).ready,false);
 assert.equal((await labConfiguration(redis,token,now-1)).ready,false);
 await redis.set('mango:portal:lab:agent','broken');
 assert.equal((await labConfiguration(redis,token,now)).ready,false);
});
test('home hides management from visitors, and lab until ready',()=>{
 const options={};
 for(const user of [null,{isOps:false,labReady:true},{isOps:true,labReady:false}])assert(!page(user,'csrf',options).includes('href="/lab"'));
 assert(page({isOps:true,labReady:true},'csrf',options).includes('href="/lab"'));
 // Management moved to Mango ID; it stays absent from the public home even for owners.
 assert(!page({isOps:true},'csrf',options).includes('href="/admin/configuration"'));
 assert(!page(null,'csrf',options).includes('href="/admin/configuration"'));
});
test('configuration authorizes writes, persists toggle, discards queue and disables lab commands',async()=>{
 const redis=new Redis(),owners=new Set(['owner']),origin='https://mango.test',agentToken='a'.repeat(48);
 const args={redis,owners,origin,agentToken},config=createConfiguration(args),lab=createLab(args);
 const server=http.createServer(async(req,res)=>{
  const session=req.headers['x-user']?{sub:req.headers['x-user'],csrf:'csrf'}:null,url=new URL(req.url,origin);
  try{if(await config(req,res,url,session))return;if(await lab(req,res,url,session))return;res.writeHead(404);res.end();}catch{res.writeHead(503);res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const headers={'x-user':'owner',Origin:origin,'X-CSRF-Token':'csrf','Content-Type':'application/json'};
 const call=(path,method='GET',h={},value)=>fetch(base+path,{method,headers:h,redirect:'manual',body:value===undefined?undefined:JSON.stringify(value)});
 try{
  const anon=await call('/admin/configuration');assert.equal(anon.status,303);assert.equal(anon.headers.get('location'),'/login?next=/admin/configuration');
  assert.equal((await call('/api/configuration/lab')).status,401);
  assert.equal((await call('/admin/configuration','GET',{'x-user':'other'})).status,403);
  assert.equal((await call('/api/configuration/lab','PUT',{...headers,Origin:'https://other.test'},{enabled:true})).status,403);
  assert.equal((await call('/api/configuration/lab','PUT',{...headers,'X-CSRF-Token':'wrong'},{enabled:true})).status,403);
  assert.equal((await call('/api/configuration/lab','PUT',headers,{enabled:'true'})).status,400);
  assert.equal((await call('/api/configuration/lab','PUT',headers,{enabled:true,token:'secret'})).status,400);
  assert.equal((await call('/api/configuration/lab','PUT',headers,{enabled:true})).status,200);
  const another=createConfiguration(args);assert.equal(typeof another,'function');
  assert.equal((await (await call('/api/configuration/lab','GET',headers)).json()).enabled,true);
  redis.queues.set('mango:portal:lab:queue',['old-command']);
  assert.equal((await call('/api/configuration/lab','PUT',headers,{enabled:false})).status,200);
  assert.equal(redis.queues.has('mango:portal:lab:queue'),false);
  const closed=await call('/lab','GET',headers);assert.equal(closed.status,303);assert.equal(closed.headers.get('location'),'/admin/configuration');
  assert.equal((await call('/lab/guide','GET',headers)).status,200);
  assert.equal((await call('/lab/api/jobs','POST',headers,{serial:'ABC',action:'info'})).status,409);
  const poll=await call('/lab/agent/poll','POST',{Authorization:'Bearer '+agentToken,'Content-Type':'application/json'},{devices:[]});
  assert.equal(poll.status,200);assert.equal((await poll.json()).job,null);
  const state=await (await call('/api/configuration/lab','GET',headers)).json();
  assert.equal(state.online,true);assert.equal(state.ready,false);assert(!JSON.stringify(state).includes(agentToken));
 }finally{await new Promise(r=>server.close(r));}
});
