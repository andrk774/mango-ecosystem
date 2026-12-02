import {test} from 'node:test';
import assert from 'node:assert/strict';
import {safeAvatar,profileUpdate,exportData} from '../src/model.js';
test('avatars accept only bounded WebP data and reject URLs/SVG/script',()=>{
 for(const value of ['javascript:alert(1)','https://tracker.test/pic','data:image/svg+xml;base64,PHN2Zz4=',null,'data:image/webp;base64,'+'a'.repeat(17000)])assert.equal(safeAvatar(value),'');
 assert.equal(safeAvatar('data:image/webp;base64,UklGRg=='),'data:image/webp;base64,UklGRg==');
});
test('profile write cannot elevate privileges or verify its own email',()=>{
 const update=profileUpdate({username:'user',attributes:{locale:['ru']},emailVerified:true,realmRoles:['admin']},{firstName:' Anna ',lastName:' Test ',email:' new@example.com ',emailVerified:true},'bad');
 assert.equal(update.firstName,'Anna');assert.equal(update.email,'new@example.com');assert.ok(!('emailVerified' in update));assert.ok(!('realmRoles' in update));assert.deepEqual(update.attributes.locale,['ru']);assert.deepEqual(update.attributes.mangoAvatar,[]);
});
test('export whitelists profile and session fields, excludes authentication secrets',()=>{
 const result=exportData({username:'user',credentials:[{secretData:'SECRET'}],accessToken:'TOKEN'},[{sessions:[{id:'s',token:'TOKEN',clients:[]}]}],[{clientId:'a',clientSecret:'SECRET'}]);
 assert.ok(!JSON.stringify(result).includes('SECRET'));assert.ok(!JSON.stringify(result).includes('TOKEN'));assert.equal(result.devices[0].sessions[0].id,'s');
});
