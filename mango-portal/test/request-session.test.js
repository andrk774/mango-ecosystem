import {test} from 'node:test';
import assert from 'node:assert/strict';
import {requestSession} from '../src/ops-access.js';

const record=Object.freeze({
  id:'browser-session', sub:'subject', name:'Alex', csrf:'csrf', sid:'provider-session',
  idToken:'provider-token', email:'alex@example.test', isOps:true, labMember:true, labReady:true
});

test('request identity excludes provider tokens and restores privileges only from current policy',()=>{
  const old=process.env.MANGO_OWNER_FILE;
  try {
    delete process.env.MANGO_OWNER_FILE;
    const owners=new Set([record.sub]);
    const elevated=requestSession(record,record.id,owners);
    assert.deepEqual(elevated,{sub:record.sub,name:record.name,csrf:record.csrf,isOps:true});
    owners.clear();
    const ordinary=requestSession(record,record.id,owners);
    assert.deepEqual(ordinary,{...elevated,isOps:false});
    assert.equal(record.idToken,'provider-token');
    assert.equal(requestSession({...record,name:{}},record.id,owners).name,'Mango');
  } finally {
    if (old!==undefined) process.env.MANGO_OWNER_FILE=old;
  }
});

test('missing, malformed or unrelated session records do not provide an identity',()=>{
  const owners=new Set([record.sub]);
  for(const invalid of [null,{}, {...record,sub:' '}, {...record,id:'another-session'},
      {...record,csrf:''}, {...record,csrf:null}, {...record,sub:42}]) {
    assert.equal(requestSession(invalid,record.id,owners),null);
  }
  assert.equal(requestSession(record,undefined,owners),null);
});
