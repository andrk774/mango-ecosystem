import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {centralOwner} from '../src/owner-access.js';
test('owner snapshot fails closed on expiry, invalid issuer, absence or forged timestamp',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mango-owner-'));const file=join(dir,'owners.json');const now=1700000000000;
 const valid={issuer:'https://id.test',subjects:['owner'],expires:now/1000+90};
 try{
  assert.equal(centralOwner('owner',file,valid.issuer,now),false);
  writeFileSync(file,JSON.stringify(valid));assert.equal(centralOwner('owner',file,valid.issuer,now),true);
  assert.equal(centralOwner('ordinary',file,valid.issuer,now),false);assert.equal(centralOwner('owner',file,'https://other.test',now),false);
  assert.equal(centralOwner('owner',file,valid.issuer,now+90000),false);
  writeFileSync(file,JSON.stringify({...valid,expires:now/1000+9999}));assert.equal(centralOwner('owner',file,valid.issuer,now),false);
  writeFileSync(file,'invalid');assert.equal(centralOwner('owner',file,valid.issuer,now),false);
 }finally{rmSync(dir,{recursive:true,force:true})}
});
import {opsAccess} from '../src/ops-access.js';
test('explicit ownership only, central policy replaces local policy on every request',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mango-policy-')),file=join(dir,'owners.json');
 const oldFile=process.env.MANGO_OWNER_FILE,oldIssuer=process.env.OIDC_ISSUER;
 const owners=new Set(['local','', ' ']);
 try {
  delete process.env.MANGO_OWNER_FILE;
  for(const sub of [null,'',' ',42])assert.equal(opsAccess({sub},owners),403);
  assert.equal(opsAccess({sub:'local'},owners),200);
  process.env.MANGO_OWNER_FILE=file;
  assert.equal(opsAccess({sub:'local'},owners),403);
  const issuer='https://id.example.test/realms/mango';
  const save=subjects=>writeFileSync(file,JSON.stringify({issuer,expires:Math.floor(Date.now()/1000)+90,subjects}));
  save(['central']);delete process.env.OIDC_ISSUER;
  assert.equal(opsAccess({sub:'central'},owners),403);
  process.env.OIDC_ISSUER=issuer;
  assert.equal(opsAccess({sub:'central'},owners),200);
  assert.equal(opsAccess({sub:'local'},owners),403);
  save([]);assert.equal(opsAccess({sub:'central'},owners),403);
 } finally {
  for (const [key,val] of Object.entries({MANGO_OWNER_FILE:oldFile,OIDC_ISSUER:oldIssuer})) {
   if(val===undefined)delete process.env[key];else process.env[key]=val;
  }
  rmSync(dir,{recursive:true,force:true});
 }
});
