import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scopeLabel} from '../src/model.js';
test('scope descriptions resolve Keycloak translation keys without exposing templates',()=>{
 assert.equal(scopeLabel({name:'${profileScopeConsentText}'}),'Профиль и фото');
 assert.equal(scopeLabel({name:'${emailScopeConsentText}'}),'Электронная почта');
 assert.equal(scopeLabel({name:'profile',displayText:'${unknown}'}),'Профиль и фото');
 assert.equal(scopeLabel({name:'SocialNet'}),'SocialNet');
 assert.equal(scopeLabel({name:'${futureScope}',displayText:'Мои документы'}),'Мои документы');
 assert.equal(scopeLabel({name:'${futureScope}'}),'Дополнительное разрешение');
 assert.equal(scopeLabel(null),'Дополнительное разрешение');
});
