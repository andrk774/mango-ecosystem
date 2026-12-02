import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,writeFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore,inspectApk,metadata} from '../src/app-store.js';
import {storeBlock} from '../src/app-store-view.js';
function apk(){const name=Buffer.from('AndroidManifest.xml'),data=Buffer.alloc(130);const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+name.length,12);end.writeUInt32LE(local.length+name.length+data.length,16);return Buffer.concat([local,name,data,central,name,end])}
const app={id:'demo',title:'Demo',version:'1.0',description:'Test app',published:true};
test('metadata rejects traversal, excessive text and non-boolean visibility',()=>{assert.throws(()=>metadata({...app,id:'../../a'}));assert.throws(()=>metadata({...app,published:'false'}));assert.throws(()=>metadata({...app,title:'x'.repeat(71)}))});
test('cards escape names and disappear when the catalogue is disabled',()=>{assert.equal(storeBlock({enabled:false,apps:[app]}),'');const html=storeBlock({enabled:true,apps:[{...app,title:'<script>alert(1)</script>',size:10,url:'/safe'}]});assert(!html.includes('<script>'));assert(html.includes('&lt;script&gt;'))});
test('APK checks reject ordinary files and missing manifests',async()=>{const root=await mkdtemp(join(tmpdir(),'mango-apk-'));try{const path=join(root,'test');await writeFile(path,'hello');await assert.rejects(inspectApk(path));const bytes=apk();await writeFile(path,bytes);assert.equal(await inspectApk(path),bytes.length);await writeFile(path,Buffer.from(bytes.toString('latin1').replaceAll('AndroidManifest.xml','XXXXXXXXXXXXXXXXXXX'),'latin1'));await assert.rejects(inspectApk(path))}finally{await rm(root,{recursive:true,force:true})}});
test('HTTP lifecycle: authorization, CSRF, upload, visibility, persistence, ranges and deletion',async()=>{
 const root=await mkdtemp(join(tmpdir(),'mango-store-'));const owners=new Set(['owner']),origin='https://mango.test';let store=createStore({directory:root,owners,origin});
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
  store=createStore({directory:root,owners,origin});const publicData=await(await fetch(url+'/api/apps')).json();assert.equal(publicData.apps.length,1);
  const download=publicData.apps[0].url;assert.equal(saved.sha256,publicData.apps[0].sha256);
  const partial=await fetch(url+download,{headers:{Range:'bytes=0-3'}});assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,4);
  assert.equal((await fetch(url+download,{headers:{Range:'bytes=99999-'}})).status,416);
  assert.deepEqual(Buffer.from(await(await fetch(url+download)).arrayBuffer()),apk());
  const broken=await fetch(url+'/api/apps/admin/upload',{method:'POST',headers:{...headers,'X-App-Metadata':encodeURIComponent(JSON.stringify(app))},body:'not an apk'});assert.equal(broken.status,400);
  assert.equal((await store.catalog()).apps[0].sha256,saved.sha256);assert(!(await readdir(join(root,'files'))).some(f=>f.endsWith('.upload')));
  await post('/api/apps/admin/settings',{enabled:false});assert.equal((await store.catalog()).apps.length,0);
  await post('/api/apps/admin/delete',{id:app.id});assert.equal((await fetch(url+download)).status,404);
 }finally{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true})}
});
