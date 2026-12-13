import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer, get} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {createStore} from '../src/app-store.js';
import {publicResponse} from '../src/public-response.js';

async function serve(t,handler){
 const server=createServer(handler);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return 'http://127.0.0.1:'+server.address().port;
}

test('Mango Store presents SocialNet releases by channel and leaves unrelated apps and private drafts untouched', async t=>{
 const directory=await mkdtemp(join(tmpdir(),'socialnet-store-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const origin='https://social.test';
 const store=createStore({directory,origin,updateOrigin:origin,owners:new Set()});
 const root=join(directory,'socialnet-releases'),pub=join(root,'published');
 const file=Buffer.from('signed fixture');
 const sha256=createHash('sha256').update(file).digest('hex');
 const a={packageName:'com.socialnet.mobile',versionName:'1.1',versionCode:22,minSdk:26,sha256,size:file.length,notes:'changes',channel:'release',updatedAt:'2026-12-13T12:00:00Z'};
 const old={id:'socialnet',title:'SocialNet',version:'1.0',published:true,size:4,sha256:'b'.repeat(64),android:{...a,versionCode:21,versionName:'1.0'}};
 const other={...old,id:'another',android:{packageName:'org.example.app'}};
 const metadata=join(directory,'catalog.json');
 const save=()=>writeFile(metadata,JSON.stringify({schema:1,enabled:true,apps:[old,other],updates:{release:old}}));
 await save();
 const base=await serve(t,(req,res)=>store.route(req,res,new URL(req.url,origin),null));
 const path='/static/downloads/android/';
 const latest=async()=> (await fetch(base+path+'release.json')).json();
 assert.equal((await latest()).versionCode,21);
 await mkdir(pub,{recursive:true});
 await mkdir(join(root,'pending'));
 await writeFile(join(root,'pending','release.json'),JSON.stringify(a));
 assert.equal((await latest()).versionCode,21);
 assert.equal((await fetch(base+path+sha256+'.apk')).status,404);
 await writeFile(join(pub,sha256+'.apk'),file);
 await writeFile(join(pub,'release.json'),JSON.stringify(a));
 const next=await latest();
 assert.equal(next.versionCode,22);
 assert.equal(next.url,origin+path+sha256+'.apk');
 assert.equal((await fetch(base+path+'debug.json')).status,404);
 const catalog=await store.catalog();
 assert.deepEqual(catalog.apps.map(x=>[x.id,x.version]),[['socialnet','1.1'],['another','1.0']]);
 for(const url of [path+sha256+'.apk',catalog.apps[0].url]){
  const response=await fetch(base+url,{headers:{Range:'bytes=2-4'}});
  assert.equal(response.status,206);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),file.subarray(2,5));
 }
 old.android.versionCode=23;
 await save();
 assert.equal((await latest()).versionCode,23);
 await writeFile(join(pub,'release.json'),JSON.stringify({...a,sha256:'../pending'}));
 assert.equal((await fetch(base+path+'release.json')).status,503);
});

test('anonymous transfer supports gzip, refusal of gzip, and conditional asset requests',async t=>{
 const body='Новости Mango '.repeat(3000);
 const base=await serve(t,(req,res)=>publicResponse(req,res,body,'text/css',req.url==='/a.css'));
 const load=(path,headers)=>new Promise((resolve,reject)=>{
  get(base+path,{headers},res=>{
   const chunks=[];
   res.on('data',b=>chunks.push(b));
   res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
  }).on('error',reject);
 });
 const html=await load('/',{'accept-encoding':'br, gzip'});
 assert.equal(html.headers['content-encoding'],'gzip');
 assert.equal(html.headers.etag,undefined);
 assert.equal(gunzipSync(html.body).toString(),body);
 const css=await load('/a.css',{'accept-encoding':'gzip;q=0, *'});
 assert.equal(css.body.toString(),body);
 assert.equal((await load('/a.css',{'if-none-match':css.headers.etag})).status,304);
});
