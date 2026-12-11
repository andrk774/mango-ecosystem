import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStore} from '../src/app-store.js';
import {readManifest} from '../src/apk-manifest.js';
import {apkFixture} from './apk-fixture.js';

test('updates: published APK -> manifest/download; drafts retain release; channels, rollback rejection, access and deletion',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'mango-updates-')),origin='https://mango.test',headers={Origin:origin,'X-CSRF-Token':'csrf','X-Test-Owner':'yes'};
 let store=createStore({directory,origin,owners:new Set(['owner']),updateOrigin:'https://social.test',scan:async()=>{}});
 const server=http.createServer(async(req,res)=>{const handled=await store.route(req,res,new URL(req.url,origin),req.headers['x-test-owner']==='yes'?{sub:'owner',csrf:'csrf'}:null);if(!handled){res.writeHead(404);res.end()}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const upload=(options={},published=true,id='socialnet')=>fetch(base+'/api/apps/admin/upload',{method:'POST',headers:{...headers,'X-App-Metadata':encodeURIComponent(JSON.stringify({id,title:'SocialNet',version:'incorrect manual version',description:'Changes',published}))},body:apkFixture({packageName:'com.socialnet.mobile',...options})});
 const latest=()=>fetch(base+'/static/downloads/android/debug.json');
 try{
  assert.equal((await latest()).status,404);
  assert.equal((await upload({},false)).status,201);assert.equal((await latest()).status,404);
  assert.equal((await upload()).status,201);let manifest=await(await latest()).json();assert.equal(manifest.versionCode,1);assert.equal(manifest.versionName,'1.0');assert.equal(manifest.packageName,'com.socialnet.mobile');assert(manifest.url.startsWith('https://social.test/'));
  assert.equal((await(await fetch(base+'/api/apps')).json()).enabled,false); // hidden homepage does not disable updates
  assert.deepEqual(Buffer.from(await(await fetch(base+new URL(manifest.url).pathname)).arrayBuffer()),apkFixture({packageName:'com.socialnet.mobile'}));
  assert.equal((await upload({versionCode:2,versionName:'2.0'},false)).status,201);assert.equal((await(await latest()).json()).versionCode,1);
  assert.equal((await upload({versionCode:2,versionName:'2.0'})).status,201);assert.equal((await(await latest()).json()).versionCode,2);
  assert.equal((await upload()).status,409);assert.equal((await upload({versionCode:2,versionName:'changed bytes'})).status,409);
  assert.equal((await upload({packageName:'com.wrong.package',versionCode:3})).status,400);
  assert.equal((await upload({debug:false,versionCode:3})).status,400);
  assert.equal((await upload({debug:false,versionCode:3},true,'socialnet-release')).status,201);
  assert.equal((await(await fetch(base+'/static/downloads/android/release.json')).json()).versionCode,3);
  store=createStore({directory,origin,owners:new Set(['owner']),updateOrigin:'https://social.test',scan:async()=>{}});assert.equal((await(await latest()).json()).versionCode,2);
  assert.equal((await fetch(base+'/api/apps/admin/delete',{method:'POST',body:JSON.stringify({id:'socialnet'})})).status,401);
  assert.equal((await fetch(base+'/api/apps/admin/delete',{method:'POST',headers,body:JSON.stringify({id:'socialnet'})})).status,200);
  assert.equal((await latest()).status,404);assert.equal((await fetch(base+'/static/downloads/android/release.json')).status,200);
  const catalog=JSON.parse(await readFile(join(directory,'catalog.json'),'utf8'));assert(!catalog.updates.debug);
 }finally{await new Promise(r=>server.close(r));await rm(directory,{recursive:true,force:true})}
});
test('bounded manifest parser rejects truncated/oversized chunks',()=>{
 for(const b of [Buffer.alloc(0),Buffer.alloc(8),Buffer.from([3,0,8,0,255,255,255,127])])assert.throws(()=>readManifest(b));
});
