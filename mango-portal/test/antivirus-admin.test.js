import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,mkdir,readdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateAntivirusCommand,enqueueAntivirus,createAntivirusAdmin,antivirusPage} from '../src/antivirus-admin.js';

const config={mirror:'official',max_file_mb:1024,scan_timeout_ms:180000,max_archive_files:10000,max_recursion:20};
const command={action:'configure',reason:'Плановое изменение настроек',revision:0,config};
test('antivirus configuration accepts only bounded values and named mirrors',()=>{
 assert(validateAntivirusCommand(command));
 for(const field of ['max_file_mb','scan_timeout_ms','max_archive_files','max_recursion']){
  for(const value of [-1,0,1e9,2.2,'20'])assert(!validateAntivirusCommand({...command,config:{...config,[field]:value}}));
 }
 for(const change of [{action:'shell'},{reason:'short'},{revision:-1},{config:{...config,mirror:'https://arbitrary.invalid'}},{config:{...config,command:'anything'}}])assert(!validateAntivirusCommand({...command,...change}));
 assert(!antivirusPage({configured:true,at:new Date(Date.now()+100000).toISOString(),config},'csrf').includes('<fieldset >'));
 assert(!antivirusPage({configured:true,at:new Date().toISOString(),config,history:[{action:'<script>',result:'test',reason:'<img onerror=alert(1)>',at:''}]},'csrf').includes('<img onerror'));
});
test('queue publication is atomic and contains only the authenticated actor',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'mango-av-queue-'));await mkdir(join(dir,'requests'));
 try{
  const id=await enqueueAntivirus(dir,command,'owner-subject');
  assert.deepEqual(await readdir(join(dir,'requests')),[id+'.json']);
  const payload=JSON.parse(await readFile(join(dir,'requests',id+'.json'),'utf8'));
  assert.equal(payload.actor,'owner-subject');assert.equal(payload.id,id);assert.equal(payload.config.mirror,'official');
  await assert.rejects(()=>enqueueAntivirus(dir,{...command,action:'delete'},'owner-subject'));
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('only the central owner with same-origin CSRF may enqueue changes; stale status is closed',async()=>{
 let state={configured:true,healthy:true,at:new Date().toISOString(),config},jobs=[];
 const handler=createAntivirusAdmin({owners:new Set(['owner']),origin:'https://mango.test',readStatus:async()=>state,enqueue:async input=>{jobs.push(input);return '11111111-1111-4111-8111-111111111111'}});
 const server=http.createServer(async(req,res)=>{const session=req.headers['x-user']?{sub:req.headers['x-user'],csrf:'test-csrf'}:null;try{if(!await handler(req,res,new URL(req.url,'https://mango.test'),session)){res.writeHead(404);res.end()}}catch{res.writeHead(500);res.end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/admin/antivirus';
 const call=(user,method='GET',origin='https://mango.test',csrf='test-csrf')=>fetch(url,{method,redirect:'manual',headers:{...(user?{'x-user':user}:{}),origin,'content-type':'application/x-www-form-urlencoded'},...(method==='POST'?{body:new URLSearchParams({action:'update',reason:'Плановое обновление сигнатур',csrf,revision:'0'})}:{})});
 try{
  assert.equal((await call()).status,303);assert.equal((await call('other')).status,403);
  assert.equal((await call('owner')).status,200);
  assert.equal((await call('owner','POST','https://other.test')).status,403);
  assert.equal((await call('owner','POST','https://mango.test','wrong')).status,403);
  assert.equal(jobs.length,0);
  assert.equal((await call('owner','POST')).status,303);assert.equal(jobs.length,1);assert.equal(jobs[0].actor,'owner');
  state={...state,at:new Date(Date.now()-100000).toISOString()};assert.equal((await call('owner','POST')).status,503);assert.equal(jobs.length,1);
 }finally{await new Promise(r=>server.close(r))}
});

test('owner view separates service, signatures, client policy and missing observations',async()=>{
 const {antivirusPage}=await import('../src/antivirus-admin.js');
 const state={configured:true,healthy:true,at:new Date().toISOString(),
  signatures:{loaded:28225,available:28226,state:'mismatch',matched:false,age_seconds:3700},
  clients:{'messenger-api':'required',cloudbox:'network',portal:'<script>never</script>'}};
 const html=antivirusPage(state,'csrf');
 for(const text of ['Версии различаются','28225','28226','1 ч 1 мин','Проверить сеть','Обязательная проверка'])assert.ok(html.includes(text),text);
 assert(!html.includes('never'));
 state.signatures.state='stale';
 assert.match(antivirusPage(state,'csrf'),/База старше 48 часов/);
 state.at='2020-01-01T12:00:00Z';
 assert.doesNotMatch(antivirusPage(state,'csrf'),/28225|Базы актуальны|Обязательная проверка/);
});
