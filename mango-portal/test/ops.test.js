import {test} from 'node:test';
import assert from 'node:assert/strict';
import {opsAccess} from '../src/ops-access.js';
import {opsPage} from '../src/ops-view.js';
test('monitoring rejects anonymous and other users including client-supplied admin flags',()=>{
 const owners=new Set(['owner-sub']);
 assert.equal(opsAccess(null,owners),303);
 assert.equal(opsAccess({sub:'other',isOps:true,role:'admin'},owners),403);
 assert.equal(opsAccess({sub:'owner-sub'},owners),200);
 assert.equal(opsAccess({sub:'owner-sub'},new Set()),403);
});
test('monitoring renders incident text safely and never marks stale status healthy',()=>{
 const data={checkedAt:'broken',checks:{a:{title:'<script>evil</script>',ok:true}},incidents:[{at:'now',title:'A',event:'<img onerror=x>'}]};
 const html=opsPage(data);
 assert.ok(html.includes('Нет свежих данных'));
 assert.ok(html.includes('&lt;script&gt;'));
 assert.ok(!html.includes('<script>'));
 assert.ok(!html.includes('<img onerror'));
 assert.ok(!html.includes('<td>Работает</td>'));
});
