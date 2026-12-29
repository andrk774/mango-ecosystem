import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore,inspectApk,metadata} from '../src/app-store.js';
import {storeBlock} from '../src/app-store-view.js';
import {apkFixture as apk} from './apk-fixture.js';
const app={id:'demo',title:'Demo',version:'1.0',description:'Test app',published:true};
test('metadata rejects traversal, excessive text and non-boolean visibility',()=>{assert.throws(()=>metadata({...app,id:'../../a'}));assert.throws(()=>metadata({...app,published:'false'}));assert.throws(()=>metadata({...app,title:'x'.repeat(71)}))});
test('cards escape names and disappear when the catalogue is disabled',()=>{assert.equal(storeBlock({enabled:false,apps:[app]}),'');const html=storeBlock({enabled:true,apps:[{...app,title:'<script>alert(1)</script>',size:10,url:'/safe'}]});assert(!html.includes('<script>'));assert(html.includes('&lt;script&gt;'))});
test('APK checks reject ordinary files and missing manifests',async()=>{const root=await mkdtemp(join(tmpdir(),'mango-apk-'));try{const path=join(root,'test');await writeFile(path,'hello');await assert.rejects(inspectApk(path));const bytes=apk();await writeFile(path,bytes);assert.equal(await inspectApk(path),bytes.length);await writeFile(path,Buffer.from(bytes.toString('latin1').replaceAll('AndroidManifest.xml','XXXXXXXXXXXXXXXXXXX'),'latin1'));await assert.rejects(inspectApk(path))}finally{await rm(root,{recursive:true,force:true})}});
test('HTTP lifecycle: authorization, CSRF, upload, visibility, persistence, ranges and deletion',async()=>{
 const root=await mkdtemp(join(tmpdir(),'mango-store-'));const owners=new Set(['owner']),origin='https://mango.test';let scanError=null,scans=0;const scan=async()=>{scans++;if(scanError)throw scanError};let store=createStore({directory:root,owners,origin,scan});
 const server=http.createServer(async(req,res)=>{const session=req.headers['x-test-role']==='owner'?{sub:'owner',csrf:'secret'}:req.headers['x-test-role']==='user'?{sub:'user',csrf:'secret'}:null;await store.route(req,res,new URL(req.url,origin),session)});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const headers={'X-Test-Role':'owner','X-CSRF-Token':'secret',Origin:origin};
 const post=(path,body,h=headers)=>fetch(url+path,{method:'POST',headers:h,body:JSON.stringify(body)});
 try{
  assert.equal((await fetch(url+'/api/apps/admin')).status,401);
  assert.equal((await fetch(url+'/api/apps/admin',{headers:{'X-Test-Role':'user'}})).status,403);
  assert.equal((await post('/api/apps/admin/settings',{enabled:true},{...headers,Origin:'https://evil.test'})).status,403);
  assert.equal((await post('/api/apps/admin/settings',{enabled:true},{...headers,'X-CSRF-Token':'wrong'})).status,403);
  const upload=await fetch(url+'/api/apps/admin/upload',{method:'POST',headers:{...headers,'X-App-Metadata':encodeURIComponent(JSON.stringify(app))},body:apk()});assert.equal(upload.status,201);const saved=await upload.json();
  assert.equal((await (await fetch(url+'/api/apps')).json()).apps.length,0);
  assert.equal((await post('/api/apps/admin/settings',{enabled:true})).status,200);
  store=createStore({directory:root,owners,origin,scan});const publicData=await(await fetch(url+'/api/apps')).json();assert.equal(publicData.apps.length,1);
  const download=publicData.apps[0].url;assert.equal(saved.sha256,publicData.apps[0].sha256);
  const partial=await fetch(url+download,{headers:{Range:'bytes=0-3'}});assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,4);
  assert.equal((await fetch(url+download,{headers:{Range:'bytes=99999-'}})).status,416);
  assert.deepEqual(Buffer.from(await(await fetch(url+download)).arrayBuffer()),apk());
  const stored=join(root,'files',saved.sha256+'.apk');
  const modified=Buffer.from(apk());modified[modified.length-1]^=1;
  await writeFile(stored,modified);
  // A previously cached verdict cannot outlive a same-length change.
  for(const options of [{},{headers:{Range:'bytes=0-3'}},{method:'HEAD'}]){
   const denied=await fetch(url+download,options);
   assert.equal(denied.status,503);
   assert.equal(denied.headers.get('content-range'),null);
  }
  await writeFile(stored,apk());
  assert.equal((await fetch(url+download,{headers:{Range:'bytes=0-3'}})).status,206);
  for(const status of [422,503]){
   scanError=Object.assign(new Error('Scanner denied'),{status});
   const blocked=await fetch(url+'/api/apps/admin/upload',{method:'POST',headers:{...headers,'X-App-Metadata':encodeURIComponent(JSON.stringify(app))},body:apk()});
   assert.equal(blocked.status,status);assert.equal((await store.catalog()).apps[0].sha256,saved.sha256);
   assert(!(await readdir(join(root,'files'))).some(f=>f.endsWith('.upload')));
  }
  scanError=null;assert.equal(scans,3);
  const broken=await fetch(url+'/api/apps/admin/upload',{method:'POST',headers:{...headers,'X-App-Metadata':encodeURIComponent(JSON.stringify(app))},body:'not an apk'});assert.equal(broken.status,400);
  assert.equal((await store.catalog()).apps[0].sha256,saved.sha256);assert(!(await readdir(join(root,'files'))).some(f=>f.endsWith('.upload')));
  await post('/api/apps/admin/settings',{enabled:false});assert.equal((await store.catalog()).apps.length,0);
  await post('/api/apps/admin/delete',{id:app.id});assert.equal((await fetch(url+download)).status,404);
 }finally{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true})}
});

test('APK publication waits for a full scan and preserves the release after a scanner timeout',async()=>{
 const root=await mkdtemp(join(tmpdir(),'mango-scan-budget-')),origin='https://mango.test';
 let gate=null,entered=null;
 const scan=async(_file,options)=>{
  assert.ok(options.timeout>180000&&options.timeout<=300000,'APK client must cover the bounded daemon scan and queue');
  if(gate){entered.resolve();if(!await gate.promise)throw Object.assign(new Error('Scanner timeout'),{status:503});}
 };
 const store=createStore({directory:root,owners:new Set(['owner']),origin,scan});
 const server=http.createServer((req,res)=>store.route(req,res,new URL(req.url,origin),{sub:'owner',csrf:'secret'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const upload=versionCode=>fetch(base+'/api/apps/admin/upload',{method:'POST',headers:{Origin:origin,'X-CSRF-Token':'secret','X-App-Metadata':encodeURIComponent(JSON.stringify(app))},body:apk({packageName:'com.socialnet.mobile',versionCode,versionName:String(versionCode),debug:false})});
 const release=async()=>await(await fetch(base+'/static/downloads/android/release.json')).json();
 try{
  assert.equal((await upload(1)).status,201);
  const original=await release();
  gate=Promise.withResolvers();entered=Promise.withResolvers();
  const pending=upload(2);await entered.promise;
  assert.equal((await release()).sha256,original.sha256,'pending scan must not publish');
  gate.resolve(false);assert.equal((await pending).status,503);
  assert.equal((await release()).sha256,original.sha256,'failed scan must keep previous release');
  assert(!(await readdir(join(root,'files'))).some(f=>f.endsWith('.upload')));
  gate=null;assert.equal((await upload(2)).status,201);assert.equal((await release()).versionCode,2);
 }finally{gate?.resolve(false);await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});}
});

test('admin upload streams an APK above 256 MiB through the scanner',{skip:process.env.TEST_LARGE_APK!=='1'},async()=>{
 const root=await mkdtemp(join(tmpdir(),'mango-large-')),origin='https://mango.test';
 let scanned=false;
 const store=createStore({directory:root,owners:new Set(['owner']),origin,scan:async()=>{scanned=true}});
 const server=http.createServer((req,res)=>store.route(req,res,new URL(req.url,origin),{sub:'owner',csrf:'secret'}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const data=apk(),offset=data.readUInt32LE(data.length-6),pad=257*1024*1024;
  data.writeUInt32LE(offset+pad,data.length-6);
  async function* stream(){
   yield data.subarray(0,offset);
   const block=Buffer.alloc(1024*1024);
   for(let n=0;n<257;n++)yield block;
   yield data.subarray(offset);
  }
  const res=await fetch('http://127.0.0.1:'+server.address().port+'/api/apps/admin/upload',{method:'POST',duplex:'half',headers:{'Content-Length':String(data.length+pad),'X-CSRF-Token':'secret',Origin:origin,'X-App-Metadata':encodeURIComponent(JSON.stringify(app))},body:stream()});
  assert.equal(res.status,201);assert.equal((await res.json()).size,data.length+pad);assert.ok(scanned);
 }finally{server.close();await rm(root,{recursive:true,force:true})}
});
