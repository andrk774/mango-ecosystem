import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkAdminAccess} from '../src/admin-access.js';
test('admin link fails closed and follows server access, not local profile fields',async()=>{
 const saved={fetch:global.fetch,location:global.location};
 global.location={origin:'https://id.test'};
 const kc={token:'test-token',updateToken:async()=>{}};
 const env={realm:'mango',serverBaseUrl:'https://id.test'};
 try{
  for(const status of [401,403,404,500]){
   global.fetch=async()=>({ok:false,status});assert.equal(await checkAdminAccess(kc,env),false);
  }
  global.fetch=async(url,options)=>{assert.equal(url.href,'https://id.test/admin/realms/mango');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');return Response.json({realm:'mango'})};
  assert.equal(await checkAdminAccess(kc,env),true);
  assert.equal(await checkAdminAccess(kc,{...env,serverBaseUrl:'https://wrong.test'}),false);
  global.fetch=async()=>new Response('<html>sign in</html>');
  assert.equal(await checkAdminAccess(kc,env),false);
  global.fetch=async()=>Response.json({realm:'other'});
  assert.equal(await checkAdminAccess(kc,env),false);
  global.fetch=async()=>{throw Error('offline')};assert.equal(await checkAdminAccess(kc,env),false);
  assert.equal(await checkAdminAccess({...kc,updateToken:async()=>{throw Error('expired')}},env),false);
 }finally{global.fetch=saved.fetch;global.location=saved.location;}
});
