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
