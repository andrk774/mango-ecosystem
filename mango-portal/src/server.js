import http from 'node:http';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as oidc from 'openid-client';
import {createRemoteJWKSet, jwtVerify, customFetch as joseFetch} from 'jose';
import {createClient} from 'redis';
import {random, equal, httpsURL, secret, trustedFetch, validateLogout} from './security.js';
import {page} from './view.js';
import {opsAccess} from './ops-access.js';
import {createLab} from './lab.js';
import {createStore} from './app-store.js';
import {createConfiguration,labConfiguration} from './configuration.js';

const origin = httpsURL(process.env.PUBLIC_URL).origin;
const issuer = httpsURL(process.env.OIDC_ISSUER).href.replace(/\/$/,'');
const clientId = process.env.OIDC_CLIENT_ID || 'mango-portal';
const clientSecret = secret(process.env,'OIDC_CLIENT_SECRET');
const redisAddress = new URL(process.env.REDIS_URL);
if (!['redis:','rediss:'].includes(redisAddress.protocol) || redisAddress.password || redisAddress.search || redisAddress.hash) throw new Error('Invalid Redis endpoint');
const redis = createClient({username:decodeURIComponent(redisAddress.username)||'portal', password:secret(process.env,'REDIS_PASSWORD'), socket:{host:redisAddress.hostname,port:Number(redisAddress.port||6379),tls:redisAddress.protocol==='rediss:',connectTimeout:5000}, disableOfflineQueue:true});
redis.on('error',()=>console.error('session_store_unavailable'));
await redis.connect();
const fetch = trustedFetch(issuer,(process.env.OIDC_TRUSTED_IPS || '').split(',').filter(Boolean));
let config, keys;
async function provider() {
  if (!config) {
    const c = await oidc.discovery(new URL(issuer),clientId,{client_secret:clientSecret,id_token_signed_response_alg:'RS256'},oidc.ClientSecretPost(clientSecret),{[oidc.customFetch]:fetch});
    for (const key of ['authorization_endpoint','token_endpoint','jwks_uri','end_session_endpoint']) {
      const endpoint = c.serverMetadata()[key];
      if (endpoint && httpsURL(endpoint).origin !== new URL(issuer).origin) throw new Error('Untrusted OIDC endpoint');
    }
    oidc.enableNonRepudiationChecks(c);
    keys = createRemoteJWKSet(new URL(c.serverMetadata().jwks_uri),{[joseFetch]:fetch});
    config = c;
  }
  return config;
}
const prefix='mango:portal:';
const hash=v=>createHash('sha256').update(v).digest('hex');
const sessionKey=id=>prefix+'session:'+hash(id);
const indexKey=(kind,id)=>prefix+kind+':'+hash(issuer+'\0'+id);
const cookie=(name,value,ttl)=>`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${ttl}`;
function cookies(req) {return Object.fromEntries((req.headers.cookie || '').split(';').map(x=>x.trim().split('=').slice(0,2)));}
async function body(req) {let result='';for await (const b of req) {result+=b;if(Buffer.byteLength(result)>16384)throw new Error('Body too large');}return new URLSearchParams(result);}
function send(res,status,text,type='text/html; charset=utf-8'){res.writeHead(status,{'Content-Type':type});res.end(text);}
function redirect(res,url){res.writeHead(303,{Location:String(url)});res.end();}
async function rate(req,scope) {const key=prefix+'rate:'+scope+':'+hash(req.socket.remoteAddress || 'unknown');const n=await redis.incr(key);if(n===1)await redis.expire(key,60);if(n>30)throw new Error('Rate limit');}
async function revoke(s) {
  await redis.del(sessionKey(s.id));
  await redis.sRem(indexKey('sub',s.sub),sessionKey(s.id));
  if(s.sid)await redis.sRem(indexKey('sid',s.sid),sessionKey(s.id));
}
// Keep Origin on same-origin forms; suppress callback query referrers.
function urlPolicy(req) { return req.url?.startsWith('/auth/callback') ? 'no-referrer' : 'strict-origin'; }
const opsOwners=new Set((process.env.OPS_OWNER_SUBJECTS||'').split(',').map(s=>s.trim()).filter(Boolean));
const labAgentToken=process.env.LAB_AGENT_TOKEN_FILE?readFileSync(process.env.LAB_AGENT_TOKEN_FILE,'utf8').trim():'';
const lab=createLab({redis,owners:opsOwners,origin,agentToken:labAgentToken});
const store=createStore({directory:process.env.APK_STORE_DIR||'/var/lib/mango-apps',owners:opsOwners,origin});
const configuration=createConfiguration({redis,owners:opsOwners,origin,agentToken:labAgentToken});
const server = http.createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; img-src 'self'; form-action 'self' " + new URL(issuer).origin + "; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy',urlPolicy(req));
  try {
    const url=new URL(req.url,origin);
    if (url.origin!==origin) return send(res,400,'Invalid origin');
    if(url.pathname==='/health/live')return send(res,200,'ok','text/plain');
    if(url.pathname==='/health/ready'){await redis.ping();return send(res,200,'ok','text/plain');}
    if(['/favicon.svg','/favicon.ico'].includes(url.pathname)&&req.method==='GET')return send(res,200,readFileSync(new URL('../public/favicon.svg',import.meta.url),'utf8'),'image/svg+xml');
    if(url.pathname==='/style.css'&&req.method==='GET')return send(res,200,readFileSync(new URL('../public/style.css',import.meta.url),'utf8'),'text/css');
    const storeAssets={'/store.css':'text/css','/store.js':'text/javascript','/store-admin.js':'text/javascript','/configuration.css':'text/css','/configuration.js':'text/javascript'};
    if(storeAssets[url.pathname]&&req.method==='GET')return send(res,200,readFileSync(new URL('../public'+url.pathname,import.meta.url),'utf8'),storeAssets[url.pathname]);
    const labAssets={'/lab.css':'text/css','/lab-client.js':'text/javascript','/lab-agent-guide.txt':'text/plain; charset=utf-8'};
    if(labAssets[url.pathname]&&req.method==='GET')return send(res,200,readFileSync(new URL('../public'+url.pathname,import.meta.url),'utf8'),labAssets[url.pathname]);
    if(url.pathname.startsWith('/lab/agent/')){await lab(req,res,url,null);return;}
    const jar=cookies(req);
    if(url.pathname==='/login'&&req.method==='GET') {
      await rate(req,'login'); const c=await provider();
      const state=random(), binding=random(), nonce=random(), verifier=oidc.randomPKCECodeVerifier();
      const next=['/lab','/ops','/admin/apps','/admin/configuration'].includes(url.searchParams.get('next'))?url.searchParams.get('next'):'/';
      await redis.set(prefix+'tx:'+hash(state),JSON.stringify({binding,nonce,verifier,next}),{EX:300,NX:true});
      res.setHeader('Set-Cookie',cookie('__Host-mango_oidc',binding,300));
      return redirect(res,oidc.buildAuthorizationUrl(c,{redirect_uri:origin+'/auth/callback',scope:'openid profile email',state,nonce,code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256'}));
    }
    if(url.pathname==='/auth/callback'&&req.method==='GET') {
      const state=url.searchParams.get('state');
      if(!state||state.length>128)throw new Error('Invalid transaction');
      const raw=await redis.getDel(prefix+'tx:'+hash(state));
      if(!raw)throw new Error('Expired transaction');const tx=JSON.parse(raw);
      if(!equal(tx.binding,jar['__Host-mango_oidc']))throw new Error('Browser mismatch');
      const c=await provider();
      const tokens=await oidc.authorizationCodeGrant(c,url,{pkceCodeVerifier:tx.verifier,expectedState:state,expectedNonce:tx.nonce,idTokenExpected:true});
      const claims=tokens.claims();
      if(!claims?.sub)throw new Error('Missing subject');
      const id=random(); const s={id,sub:claims.sub,sid:claims.sid,issued:claims.iat,name:claims.name||claims.preferred_username||'Mango',csrf:random(),idToken:tokens.id_token};
      // Atomic logout cutoff check + insertion closes callback/backchannel race.
      const result=await redis.eval(`local a=tonumber(redis.call('GET',KEYS[1]) or '0'); local b=tonumber(redis.call('GET',KEYS[2]) or '0'); if math.max(a,b)>=tonumber(ARGV[1]) then return 0 end; redis.call('SET',KEYS[3],ARGV[2],'EX',28800); redis.call('SADD',KEYS[4],KEYS[3]); redis.call('EXPIRE',KEYS[4],28800); if ARGV[3]=='1' then redis.call('SADD',KEYS[5],KEYS[3]); redis.call('EXPIRE',KEYS[5],28800) end; return 1`,{keys:[indexKey('cut-sub',s.sub),indexKey('cut-sid',s.sid||''),sessionKey(id),indexKey('sub',s.sub),indexKey('sid',s.sid||'')],arguments:[String(s.issued),JSON.stringify(s),s.sid?'1':'0']});
      if(result!==1)throw new Error('Session logged out');
      if(jar['__Host-mango_portal']){const previous=await redis.get(sessionKey(jar['__Host-mango_portal']));if(previous)await revoke(JSON.parse(previous));}
      res.setHeader('Set-Cookie',[cookie('__Host-mango_portal',id,28800),cookie('__Host-mango_oidc','',0)]);
      return redirect(res,origin+(['/lab','/ops','/admin/apps','/admin/configuration'].includes(tx.next)?tx.next:'/'));
    }
    if(url.pathname==='/auth/backchannel-logout'&&req.method==='POST') {
      await rate(req,'backchannel'); await provider();const form=await body(req);
      const {payload}=await jwtVerify(form.get('logout_token')||'',keys,{issuer,audience:clientId,algorithms:['RS256'],clockTolerance:30});
      validateLogout(payload);
      const kind=payload.sid?'sid':'sub', target=payload.sid||payload.sub;
      const result=await redis.eval(`if not redis.call('SET',KEYS[1],'1','EX',300,'NX') then return 0 end; local old=tonumber(redis.call('GET',KEYS[2]) or '0'); if tonumber(ARGV[1])>old then redis.call('SET',KEYS[2],ARGV[1],'EX',28800) end; local ids=redis.call('SMEMBERS',KEYS[3]); for _,id in ipairs(ids) do redis.call('DEL',id) end; redis.call('DEL',KEYS[3]); return 1`,{keys:[prefix+'replay:'+hash(issuer+'\0'+payload.jti),indexKey('cut-'+kind,target),indexKey(kind,target)],arguments:[String(payload.iat)]});
      if(result!==1)return send(res,400,'Logout replay','text/plain');
      return send(res,200,'ok','text/plain');
    }
    const raw=jar['__Host-mango_portal']?await redis.get(sessionKey(jar['__Host-mango_portal'])):null;
    const session=raw?JSON.parse(raw):null;
    if(session){session.isOps=opsAccess(session,opsOwners)===200;session.labReady=session.isOps&&(await labConfiguration(redis,labAgentToken)).ready;}
    if(await configuration(req,res,url,session))return;
    if(await store.route(req,res,url,session))return;
    if(await lab(req,res,url,session))return;
    if(url.pathname==='/ops'&&req.method==='GET'){
      const access=opsAccess(session,opsOwners);
      if(access===303)return redirect(res,'/login');
      if(access!==200)return send(res,403,'Доступ к мониторингу запрещён','text/plain; charset=utf-8');
      const {opsPage}=await import('./ops-view.js');
      let status;try{status=JSON.parse(readFileSync('/run/mango-ops/status.json','utf8'));}catch{status={};}
      return send(res,200,opsPage(status));
    }
    if(url.pathname==='/logout'&&req.method==='POST') {
      const form=await body(req);
      if(!session||req.headers.origin!==origin||!equal(form.get('csrf'),session.csrf))return send(res,403,'Запрос отклонён');
      await revoke(session);res.setHeader('Set-Cookie',cookie('__Host-mango_portal','',0));
      try {return redirect(res,oidc.buildEndSessionUrl(await provider(),{id_token_hint:session.idToken,post_logout_redirect_uri:origin+'/'}));}catch{return redirect(res,origin);}
    }
    if(['/', '/about'].includes(url.pathname)&&req.method==='GET')return send(res,200,page(session,session?.csrf,{origin,issuer,path:url.pathname,catalog:await store.catalog(),lang:url.searchParams.get('lang')==='en'?'en':'ru'}));
    send(res,404,'Страница не найдена');
  }catch{console.error('request_failed',req.method,req.url?.split('?')[0]);send(res,503,'Операция не завершена. Повторите вход или попробуйте позднее.');}
});
server.requestTimeout=600000;server.headersTimeout=10000;
server.listen(Number(process.env.PORT||8080),'0.0.0.0');
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>redis.quit().then(()=>process.exit(0))));
