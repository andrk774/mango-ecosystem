import test from 'node:test';
import assert from 'node:assert/strict';
import {page} from '../src/view.js';
test('Store link always has a visible target, including first launch',()=>{
 for(const lang of ['ru','en'])for(const catalog of [null,{enabled:false,apps:[]},{enabled:true,apps:[]}]){
  const html=page(null,'test',{catalog,lang});
  assert.equal(html.includes('/#android-apps"'),!!catalog?.enabled);
  assert.equal(html.includes('id="android-apps"'),!!catalog?.enabled);
 }
});
