import {test} from 'node:test';
import assert from 'node:assert/strict';
import {realm} from '../scripts/realm.js';

const clients=['mango-portal','socialnet-web','mango-messenger-web','cloudbox-web'];
const secrets=Object.fromEntries(clients.map((id,i)=>[id,String(i).repeat(40)]));

test('realm logging of consents and profile values requires independent explicit choices',()=>{
  const base=realm(secrets);
  const account=['GRANT_CONSENT','UPDATE_CONSENT','REVOKE_GRANT',
    'USER_DISABLED_BY_TEMPORARY_LOCKOUT','USER_DISABLED_BY_PERMANENT_LOCKOUT'];
  assert.deepEqual(base.enabledEventTypes,['LOGIN','LOGIN_ERROR','LOGOUT','REGISTER','UPDATE_PASSWORD',
    'UPDATE_EMAIL','UPDATE_TOTP','REMOVE_TOTP','VERIFY_EMAIL','RESET_PASSWORD','UPDATE_CREDENTIAL','REMOVE_CREDENTIAL']);
  for (const accountEvents of [false,true]) for (const profileEvents of [false,true]) {
    const actual=realm(secrets,{accountEvents,profileEvents});
    assert.deepEqual(actual,{...base,enabledEventTypes:[...base.enabledEventTypes,
      ...(accountEvents?account:[]),...(profileEvents?['UPDATE_PROFILE']:[])]});
  }
  assert.deepEqual(realm(secrets,{accountEvents:'false',profileEvents:'false'}),base);
});
