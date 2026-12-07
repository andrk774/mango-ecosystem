import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {adminMount as base,mountAdminRequest,adminOverview} from '../src/admin-console.js';

test('mounted console preserves OIDC endpoints, rewrites local redirects and keeps HTML/streams intact',async()=>{
 const origin='https://id.example.test';
 const server=http.createServer((req,res)=>{
  if(!mountAdminRequest(req,res,{mount:base,origin,publicOrigin:'https://example.test'})){res.writeHead(404);res.end();return;}
  if(req.url==='/local'){res.writeHead(303,{Location:'/login?next=/admin/apps'});res.end();return;}
  if(req.url==='/oidc'){res.writeHead(303,{Location:origin+'/realms/mango/protocol/openid-connect/auth?state=test'});res.end();return;}
  if(req.url==='/stream'){res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':'6'});res.write('abc');res.end('def');return;}
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(adminOverview());
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 try{
  assert.equal((await fetch(url+'/')).status,404);
  const local=await fetch(url+base+'/local',{redirect:'manual'});assert.equal(local.headers.get('location'),base+'/login?next=/admin/apps');
  const oidc=await fetch(url+base+'/oidc',{redirect:'manual'});assert.equal(oidc.headers.get('location'),origin+'/realms/mango/protocol/openid-connect/auth?state=test');
  assert.equal(await(await fetch(url+base+'/stream')).text(),'abcdef');
  const html=await(await fetch(url+base+'/')).text();assert.ok(html.includes(base+'/admin/apps'));assert.ok(html.includes('name="mango-admin-base"'));assert.ok(html.includes('/console/#/mango-ecosystem/users'));assert.equal((html.match(/<main\b/g)||[]).length,1);
 }finally{await new Promise(r=>server.close(r));}
});
