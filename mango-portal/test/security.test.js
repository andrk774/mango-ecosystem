import {test} from 'node:test';
import assert from 'node:assert/strict';
import {equal, escape, httpsURL, publicIP, validateLogout} from '../src/security.js';
test('HTML user content is escaped',()=>assert.equal(escape('<img src=x onerror="bad">'), '&lt;img src=x onerror=&quot;bad&quot;&gt;'));
test('HTTPS issuer rejects credentials, fragments, insecure scheme',()=>{for(const u of ['http://id.test','https://a:b@id.test','https://id.test/#x','https://id.test:8443']) assert.throws(()=>httpsURL(u));});
test('SSRF rejects metadata/private/loopback/mapped IPv6',()=>{for(const ip of ['169.254.169.254','127.0.0.1','10.1.2.3','192.168.1.1','172.16.1.1','100.64.1.1','::ffff:127.0.0.1'])assert.equal(publicIP(ip),false);assert.equal(publicIP('8.8.8.8'),true);});
test('constant time comparison rejects malformed CSRF',()=>{assert.equal(equal('abc','abc'),true);assert.equal(equal(undefined,'abc'),false);assert.equal(equal('é','ab'),false);});
const base={iat:1000,jti:'unique',sid:'session',events:{'http://schemas.openid.net/event/backchannel-logout':{}}};
test('logout requires fresh time, jti, target and event; nonce forbidden',()=>{assert.equal(validateLogout(base,1000),base);for(const changes of [{iat:800},{iat:1040},{iat:null},{jti:''},{nonce:'bad'},{sid:undefined},{events:{}},{events:{'http://schemas.openid.net/event/backchannel-logout':[]}}])assert.throws(()=>validateLogout({...base,...changes},1000));});
