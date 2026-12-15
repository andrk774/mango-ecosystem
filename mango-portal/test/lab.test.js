import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,readdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AntivirusError} from '../src/antivirus.js';
import {apkFixture} from './apk-fixture.js';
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
test('lab publishes APK metadata only after scanning and removes denied or unscanned uploads',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'mango-lab-av-'));
 const redis=new MemoryRedis(),origin='https://mango.test',bytes=apkFixture();let deny=null,scans=0;
 await redis.set('mango:portal:lab:enabled','true');
 const route=createLab({redis,directory,owners:new Set(['owner']),origin,agentToken:'a'.repeat(48),scan:async file=>{
  scans++;assert.deepEqual(await readFile(file),bytes);if(deny)throw new AntivirusError(deny,'Scan unavailable');
 }});
 const server=http.createServer((req,res)=>route(req,res,new URL(req.url,origin),{sub:'owner',csrf:'csrf'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const upload=()=>fetch('http://127.0.0.1:'+server.address().port+'/lab/api/apk',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':'csrf'},body:bytes});
 try{
  for(const status of [422,503]){
   deny=status;assert.equal((await upload()).status,status);
   assert.deepEqual(await readdir(directory),[]);
   assert.equal([...redis.values.keys()].filter(k=>k.startsWith('mango:portal:lab:apk:')).length,0);
   assert.equal(await redis.get('mango:portal:lab:upload-lock'),null);
  }
  deny=null;const response=await upload();assert.equal(response.status,201);const saved=await response.json();
  assert.equal(saved.size,bytes.length);assert(await redis.get('mango:portal:lab:apk:'+saved.id));
  assert.deepEqual(await readdir(directory),[saved.id+'.apk']);assert.equal(scans,3);
 }finally{await new Promise(r=>server.close(r));await rm(directory,{recursive:true,force:true});}
});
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
  const launch={serial:'ABC',action:'verifyLaunch',package:'com.socialnet.mobile'};
  assert.equal((await call('/lab/api/jobs',launch,owner)).status,409);
  const capable={version:'2',verifyLaunch:true,devices:[{serial:'ABC',state:'device'}]};
  await call('/lab/agent/poll',capable,agent);
  assert.equal((await call('/lab/api/jobs',launch,owner)).status,202);
  const task=(await (await call('/lab/agent/poll',capable,agent)).json()).job;
  assert.equal(task.action,'verifyLaunch');
  assert.equal((await call('/lab/agent/result/'+task.id,{ok:true,text:'Android'},agent)).status,200);
  const old=validateCommand({serial:'ABC',action:'tap',x:.2,y:.5});old.created=Date.now()-61000;
  await redis.set('mango:portal:lab:job:'+old.id,JSON.stringify(old));await redis.rPush('mango:portal:lab:queue',old.id);
  const expired=await (await call('/lab/agent/poll',{devices:[{serial:'ABC',state:'device'}]},agent)).json();assert.equal(expired.job,null);
  assert.equal(JSON.parse(await redis.get('mango:portal:lab:job:'+old.id)).status,'error');
 }finally{await new Promise(r=>server.close(r));}
});

test('projects, roles, scheduling, queued actions and streams stay scoped to a device',async t=>{
 const redis=new MemoryRedis();
 const origin='https://mango.test',token='b'.repeat(48);
 redis.eval=async(_script,{keys:[key],arguments:[before,next]})=>{
   if((redis.values.get(key)||'')!==before)return 0;
   if(next!==undefined)redis.values.set(key,next);
   return 1;
 };
 await redis.set('mango:portal:lab:enabled','true');
 const route=createLab({redis,owners:new Set(['owner']),origin,agentToken:token});
 const server=http.createServer((req,res)=>route(req,res,new URL(req.url,origin),{sub:req.headers['x-test-user'],csrf:'test'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>new Promise(r=>server.close(r)));
 const api=(who,path,input)=>fetch('http://127.0.0.1:'+server.address().port+'/lab/'+(who==='agent'?'agent/':'api/')+path,{
   method:input?'POST':'GET',headers:who==='agent'?{Authorization:'Bearer '+token,...(Buffer.isBuffer(input)?{'Content-Type':'image/jpeg'}:{})}:
   {Origin:origin,'x-csrf-token':'test','x-test-user':who},body:Buffer.isBuffer(input)?input:JSON.stringify(input)
 });
 const report={version:'2',live:true,devices:['A','B'].map(serial=>({serial,state:'device'}))};
 const poll=async()=> (await api('agent','poll',report)).json();
 const status=async who=>(await api(who,'status')).json();
 await poll();
 const project={revision:0,name:'SocialNet',devices:['A'],members:[{role:'operator',sub:'op'},{role:'observer',sub:'watch'}]};
 assert.equal((await api('op','projects',project)).status,403);
 assert.equal((await api('owner','projects',project)).status,200);
 assert.equal((await api('owner','projects',project)).status,409);
 const view=await status('watch');
 assert.deepEqual(view.agent.devices.map(x=>x.serial),['A']);
 assert.equal(view.groups[0].members,undefined);assert.equal(view.agent.devices[0].control,false);
 assert.equal((await api('watch','jobs',{serial:'A',action:'logs'})).status,403);
 assert.equal((await api('watch','apk',{})).status,403);
 assert.equal((await api('op','jobs',{serial:'B',action:'screen'})).status,403);
 assert.equal((await api('watch','screen?serial=B')).status,403);
 assert.equal((await api('watch','live',{serial:'B'})).status,403);
 const {id}=await (await api('watch','live',{serial:'A'})).json();
 assert.equal((await poll()).stream.id,id);
 assert.equal((await api('watch','live',{serial:'A'})).status,200);
 const frame='frame?serial=A&id='+id;
 assert.equal((await api('watch',frame)).status,204);
 assert.equal((await api('agent','frame/'+id,Buffer.from('invalid'))).status,400);
 const jpeg=Buffer.from('ffd8010203ffd9','hex');
 assert.equal((await api('agent','frame/'+id,jpeg)).status,200);
 const response=await api('watch',frame);
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),jpeg);
 assert.equal((await api('watch',frame+'&after='+response.headers.get('x-frame-id'))).status,204);
 const input={serial:'A',action:'key',key:3};
 assert.equal((await api('op','jobs',input)).status,202);
 const start=Date.now()-100,end=start+600000,slot={serial:'A',start,end};
 assert.equal((await api('watch','reserve',slot)).status,403);
 const tries=await Promise.all([api('owner','reserve',slot),api('owner','reserve',slot)]);
 assert.deepEqual(tries.map(x=>x.status).sort(),[200,409]);
 assert.equal((await api('op','reserve',slot)).status,409);
 assert.equal((await api('op','reserve',{serial:'A',start:end,end:end+60000})).status,200);
 assert.equal((await api('op','jobs',input)).status,409);
 assert.equal((await poll()).job,null);
 const held=(await status('owner')).reservations[0];
 assert.equal((await api('op','cancel',{id:held.id})).status,403);
 assert.equal((await api('owner','cancel',{id:held.id})).status,200);
 assert.equal((await api('op','jobs',{serial:'A',action:'logs',package:'com.socialnet.mobile'})).status,202);
 const {job}=await poll();
 assert.equal(job.package,'com.socialnet.mobile');
 await api('agent','result/'+job.id,{ok:true,text:'demo result'});
 assert.equal((await status('watch')).jobs.length,0);
 assert.equal((await status('op')).jobs[0].result.text,'demo result');
 const group=(await status('owner')).groups[0];
 assert.equal((await api('owner','projects',{...group,revision:1,members:[]})).status,200);
 assert.equal((await api('op','status')).status,403);
 assert.equal((await api('watch',frame)).status,403);
 assert.equal((await status('owner')).reservations.length,0);
});

test('agent filters logs by running app and never falls back to full logs for missing process',async()=>{
 const {logsCommand}=await import('../../mango-android-lab/agent.mjs');
 const job=validateCommand({serial:'A',action:'logs',package:'com.socialnet.mobile'});
 const args=await logsCommand(job.package,async cmd=>{
   assert.deepEqual(cmd,['shell','pidof','-s',job.package]);return {stdout:'124\n'};
 });
 assert.equal(args.at(-1),'--pid=124');
 await assert.rejects(logsCommand(job.package,async()=>({stdout:''})));
 await assert.rejects(logsCommand('not a package',async()=>({stdout:'12'})));
 assert.throws(()=>validateCommand({serial:'A',action:'logs',package:'invalid input'}));
});

test('live agent splits incomplete JPEGs and cancels both child processes on lease change',async()=>{
 const {createStream}=await import('../../mango-android-lab/live.mjs');
 const {PassThrough}=await import('node:stream'),{EventEmitter}=await import('node:events');
 const children=[],frames=[];
 function launch(){
   const child=Object.assign(new EventEmitter(),{stdout:new PassThrough(),stdin:new PassThrough(),kill(){this.killed=true;}});
   children.push(child);return child;
 }
 const stream=createStream({adb:'adb',ffmpeg:'ffmpeg',launch,send:async(id,b)=>frames.push([id,b.toString('hex')]),onSize:async()=>{}});
 const lease={serial:'A',id:'a'.repeat(36)};
 stream.sync(lease);stream.sync(lease);assert.equal(children.length,2);
 children[1].stdout.write(Buffer.from('55ff','hex'));children[1].stdout.write(Buffer.from('d8aaffd9','hex'));
 assert.deepEqual(frames,[[lease.id,'ffd8aaffd9']]);
 stream.sync(null);assert(children.every(c=>c.killed));
});

test('Lab launch requires the requested activity and the same running process twice',async()=>{
 const {verifyLaunch}=await import('../../mango-android-lab/agent.mjs');
 const pkg='com.socialnet.mobile',delays=[];
 const simulate=({pids=['134','134'],activity=pkg,start='Status: ok\nTotalTime: 847'}={})=>async args=>{
  const stdout={am:start,pidof:args[1]==='pidof'?pids.shift():'',
   dumpsys:args[2]==='activity'?'  topResumedActivity=ActivityRecord{00 u0 '+activity+'/.MainActivity t123}':'level: 78\nscale: 100\ntemperature: 348',
   cat:'MemAvailable: 1024000 kB'}[args[1]];
  return {stdout};
 };
 const wait=ms=>delays.push(ms);
 const r=await verifyLaunch(pkg,simulate(),wait);
 assert.equal(r.ok,true);assert.deepEqual(delays,[1200,3000]);
 for(const field of ['847 мс','78%','34.8 °C','1000 МиБ'])assert.ok(r.text.includes(field));
 await assert.rejects(verifyLaunch(pkg,simulate({activity:pkg+'.debug'}),wait),/переднем плане/);
 await assert.rejects(verifyLaunch(pkg,simulate({pids:['123','124']}),wait),/перезапустился/);
 await assert.rejects(verifyLaunch(pkg,simulate({pids:['123','']}),wait),/процесс/);
 await assert.rejects(verifyLaunch(pkg,simulate({start:'Error: Activity not found'}),wait),/не подтвердил/);
 await assert.rejects(verifyLaunch('',simulate(),wait),/пакет/);
 assert.throws(()=>validateCommand({serial:'PHONE',action:'verifyLaunch',package:[pkg]}));
});
