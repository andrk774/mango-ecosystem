import {mkdirSync,chmodSync,writeFileSync,existsSync,readFileSync,renameSync} from 'node:fs';
import {randomBytes,createHash} from 'node:crypto';
import {realm} from '../../mango-id/scripts/realm.js';
process.chdir(new URL('..',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'));
for(const dir of ['secrets','generated']) {
  mkdirSync(dir,{recursive:true,mode:0o700});chmodSync(dir,0o700);
}
mkdirSync('.runtime/ops',{recursive:true,mode:0o755});
for(const name of ['db-admin','keycloak-db','bootstrap','redis-monitor','portal-redis','mango-portal','socialnet-web','mango-messenger-web','cloudbox-web'])if(!existsSync('secrets/'+name))writeFileSync('secrets/'+name,randomBytes(36).toString('base64url'),{mode:0o600});
const read=n=>readFileSync('secrets/'+n,'utf8').trim();
const secrets=Object.fromEntries(['mango-portal','socialnet-web','mango-messenger-web','cloudbox-web'].map(n=>[n,read(n)]));
const r=realm(secrets,{local:true});
r.smtpServer={host:'mailpit',port:'1025',from:'no-reply@mango.localhost',fromDisplayName:'Mango ID',auth:'false',ssl:'false',starttls:'false'};
r.clients.find(c=>c.clientId==='mango-messenger-web').attributes['post.logout.redirect.uris']='https://messenger.mango.localhost/web/';
for (const name of ['generated/users.acl','generated/mango-realm.json'])if(existsSync(name))chmodSync(name,0o600);
writeFileSync('generated/mango-realm.json',JSON.stringify(r,null,2),{mode:0o600});
writeFileSync('generated/users.acl',`user default off resetpass -@all\nuser monitor on #${createHash('sha256').update(read('redis-monitor')).digest('hex')} -@all +ping +info\nuser portal on #${createHash('sha256').update(read('portal-redis')).digest('hex')} ~mango:portal:* +multi +exec +discard +ping +get +getdel +set +del +incr +expire +sadd +srem +smembers +eval +llen +rpush +lpush +lpop +lrange +ltrim +client|setinfo\n`,{mode:0o600});
// File-backed Compose secrets preserve the host UID. Use a private parent
// directory and separately mount only each service's required file.
const mounts='generated/mounts';
mkdirSync(mounts,{recursive:true,mode:0o700});chmodSync(mounts,0o700);
for(const file of ['generated/users.acl','generated/mango-realm.json','secrets/db-admin','secrets/redis-monitor','secrets/keycloak-db','secrets/bootstrap','secrets/portal-redis','secrets/mango-portal']){
  const dst=mounts+'/'+file.split('/').at(-1),temp=dst+'.'+randomBytes(8).toString('hex');
  writeFileSync(temp,readFileSync(file),{flag:'wx',mode:0o600});
  chmodSync(temp,0o444);renameSync(temp,dst);
}
console.log('Local-only secrets and realm prepared. Existing secrets preserved. No credentials printed.');
