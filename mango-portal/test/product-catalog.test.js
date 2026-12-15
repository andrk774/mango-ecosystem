import test from 'node:test';
import assert from 'node:assert/strict';
import {productCatalog,productGroups,productStatuses,productImplementation} from '../src/product-catalog.js';
import {ideaStates,productIdeas,releaseNotes} from '../src/product-ideas.js';
import {page} from '../src/view.js';
test('every product has a unique id, a reviewed status and two translations',()=>{
 const ids=productGroups.flatMap(g=>g.products.map(p=>p[0]));
 assert.equal(ids.length,42);
 assert.deepEqual(ids.sort(),Object.keys(productImplementation).sort());
 for(const id of ids){
  const {status,detail}=productImplementation[id];
  assert.ok(productStatuses[status]);assert.equal(detail.length,2);
  assert.ok(detail[0].trim()&&detail[1].trim()&&detail[0]!==detail[1]);
 }
 for(const id of [...Object.keys(productIdeas),...Object.keys(releaseNotes)])assert.ok(ids.includes(id));
 const ideas=Object.values(productIdeas).flat();
 assert.equal(ideas.length,62);
 assert.equal(new Set(ideas.map(row=>row[1])).size,62);
 for(const [state,ru,en] of ideas)assert.ok(ideaStates[state]&&ru&&en);
});
test('cards, status totals and release notes do not depend on JS',()=>{
 for(const lang of ['ru','en']){
  const html=productCatalog({lang});
  assert.equal(html.match(/class="product-card"/g).length,42);
  assert.equal(html.match(/class="catalog-review"/g).length,5);
  assert.equal(html.match(/class="product-open"/g).length,20);
  for(const path of ['/work/knowledge','/work/career','/work/orchestrator','/work/studio','/work/enhance','/work/vision','/ops/bulletins','/ops/doctor','/ops/audit'])
   assert.ok(html.includes('href="'+path+'"'));
  for(const tab of ["mail","calendar","ai"])assert.ok(html.includes('href="/work#'+tab+'"'));
  for(const [stage,count] of Object.entries({live:8,module:27,prototype:7,planned:0}))
   assert.equal(html.split('data-stage="'+stage+'"').length-1,count);
  assert.ok(html.includes(lang==='ru'?'Сравнение текста':'Text comparison'));
  assert.ok(!html.includes('undefined'));
 }
});
test('no dangling store link when the admin hides the APK catalog',()=>{
 assert.ok(!page(null,null,{catalog:{enabled:false}}).includes('href="#android-apps"'));
 assert.ok(page(null,null,{catalog:{enabled:true,apps:[]}}).includes('href="#android-apps"'));
});
