import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {realm} from './realm.js';
const clients=['mango-portal','socialnet-web','mango-messenger-web','cloudbox-web'];
for(const id of ['mango-workspace','mango-bank']){
 if(existsSync(new URL('../secrets/'+id,import.meta.url)))clients.push(id);
}
const secrets=Object.fromEntries(clients.map(id=>[id,readFileSync(new URL('../secrets/'+id,import.meta.url),'utf8').trim()]));
mkdirSync(new URL('../generated/',import.meta.url),{recursive:true});
writeFileSync(new URL('../generated/mango-ecosystem-realm.json',import.meta.url),JSON.stringify(realm(secrets,{local:process.argv.includes('--local')}),null,2),{mode:0o600});
console.log('Realm generated. Contains client secrets; excluded from Git.');
