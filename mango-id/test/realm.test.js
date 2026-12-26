import {test} from 'node:test';import assert from 'node:assert/strict';import {realm} from '../scripts/realm.js';
const secrets=Object.fromEntries(['mango-portal','socialnet-web','mango-messenger-web','cloudbox-web'].map((id,i)=>[id,String(i).repeat(40)]));
test('clients use exact redirects, S256 and separate secrets',()=>{const r=realm(secrets);assert.equal(r.clients.length,6);for(const c of r.clients){assert.equal(c.attributes['pkce.code.challenge.method'],'S256');assert.equal(c.fullScopeAllowed,false);assert.equal(c.directAccessGrantsEnabled,false);assert.equal(c.implicitFlowEnabled,false);assert.ok(c.redirectUris.every(x=>!x.includes('*')));if(c.publicClient){assert.equal(c.secret,undefined);assert.equal(c.enabled,false);}}});
test('bad secrets fail closed',()=>{assert.throws(()=>realm({}));assert.throws(()=>realm(Object.fromEntries(Object.keys(secrets).map(k=>[k,'x'.repeat(40)]))));});
test('verified mail, brute force and no default admin',()=>{const r=realm(secrets);assert.equal(r.verifyEmail,true);assert.equal(r.bruteForceProtected,true);assert.equal(r.users,undefined);assert.equal(r.sslRequired,'all');});

test('local Bridge uses one callback and PKCE without a shared secret',()=>{
 const r=realm(secrets,{local:true})
 const c=r.clients.find(c=>c.clientId==='mango-mobile-bridge')
 assert.deepEqual(c.redirectUris,['app.mango.bridge:/oauth2redirect'])
 assert.ok(c.publicClient&&c.enabled&&c.standardFlowEnabled&&!c.secret)
 assert.equal(c.attributes['pkce.code.challenge.method'],'S256')
 assert.equal(c.directAccessGrantsEnabled,false)
 assert.equal(c.implicitFlowEnabled,false)
 assert.equal(r.clients.filter(c=>c.publicClient&&c.enabled).length,1)
})

test('Workspace is opt-in, confidential and requires an exact redirect and a separate secret',()=>{
 const id='mango-workspace';
 assert.ok(!realm(secrets).clients.some(c=>c.clientId===id));
 for(const invalid of ['short',secrets['mango-portal']])assert.throws(()=>realm({...secrets,[id]:invalid}));
 for(const local of [true,false]){
  const client=realm({...secrets,[id]:'w'.repeat(48)},{local}).clients.find(c=>c.clientId===id);
  assert.deepEqual(client.redirectUris,['https://workspace.'+(local?'mango.localhost':'mangoecosystem.ru')+'/auth/callback']);
  assert.equal(client.attributes['pkce.code.challenge.method'],'S256');
  assert.ok(client.enabled&&client.standardFlowEnabled&&!client.publicClient&&!client.directAccessGrantsEnabled);
 }
});

test('Mango Bank has its own domain, secret and PKCE',()=>{
 const id='mango-bank';
 assert.ok(!realm(secrets).clients.some(c=>c.clientId===id));
 const both={...secrets,'mango-workspace':'w'.repeat(40),[id]:'b'.repeat(40)};
 assert.throws(()=>realm({...both,[id]:both['mango-workspace']}));
 const c=realm(both).clients.find(c=>c.clientId===id);
 assert.deepEqual(c.redirectUris,['https://bank.mangoecosystem.ru/auth/callback']);
 assert.equal(c.attributes['pkce.code.challenge.method'],'S256');
 assert.ok(!c.publicClient&&!c.implicitFlowEnabled&&!c.directAccessGrantsEnabled);
});
