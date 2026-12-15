import {randomUUID, createHash} from 'node:crypto';
import {scanFile,AntivirusError} from './antivirus.js';
import {mkdir, open, unlink, stat, readdir} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {equal} from './security.js';
import {readPolicy,hasLabRole,allowed,publicPolicy,permission,updatePolicy} from './lab-policy.js';
import {acceptFrame,agentStream,requestLive,sendFrame} from './lab-stream.js';
import {opsAccess} from './ops-access.js';
import {labEnabled} from './configuration.js';
import {labPage,labGuidePage} from './lab-view.js';

const prefix='mango:portal:lab:', idPattern=/^[a-f0-9-]{36}$/, serialPattern=/^[a-zA-Z0-9._:-]{1,100}$/;
const maxAPK=150*1024*1024;
export function validateCommand(input){
  if(!input || typeof input.serial!=='string' || !serialPattern.test(input.serial||''))throw Error('Некорректное устройство');
  const job={id:randomUUID(),serial:input.serial,action:input.action,created:Date.now(),status:'queued'};
  switch(input.action){
    case 'screen':case 'apps':case 'info':break;
    case 'logs':
      if(input.package!==undefined&&input.package!==''){
        if(typeof input.package!=='string'||input.package.length>200||!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(input.package))
          throw Error('Некорректное имя пакета');
        job.package=input.package;
      }
      break;
    case 'key':if(![3,4,187].includes(input.key))throw Error('Недопустимая кнопка');job.key=input.key;break;
    case 'tap':case 'swipe':
      for(const key of (input.action==='tap'?['x','y']:['x','y','x2','y2'])){
        if(!Number.isFinite(input[key])||input[key]<0||input[key]>1)throw Error('Некорректные координаты');job[key]=input[key];
      }break;
    case 'verifyLaunch':case 'launch':if(typeof input.package!=='string'||!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(input.package||'')||input.package.length>200)throw Error('Некорректное приложение');job.package=input.package;break;
    case 'install':if(!idPattern.test(input.apk||''))throw Error('Сначала загрузите APK');job.apk=input.apk;break;
    default:throw Error('Неизвестное действие');
  }return job;
}
export function validateDevices(devices){
  if(!Array.isArray(devices)||devices.length>32)throw Error('Invalid devices');
  return devices.map(d=>{
    if(typeof d.serial!=='string'||!serialPattern.test(d.serial)||!['device','offline','unauthorized'].includes(d.state))throw Error('Invalid device');
    return {serial:d.serial,state:d.state,model:String(d.model||d.serial).slice(0,100)};
  });
}
async function jsonBody(req,limit=16384){
  const parts=[];let size=0;
  for await(const part of req){size+=part.length;if(size>limit)throw Error('Слишком большой запрос');parts.push(part);}
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
export async function labAvailable(redis,agentToken,now=Date.now()){
  if(!agentToken||agentToken.length<32)return false;
  try{
    const report=JSON.parse(await redis.get(prefix+'agent')||'null');
    return !!report&&Number.isFinite(report.at)&&report.at<=now&&now-report.at<15000;
  }catch{return false;}
}
export function createLab({redis,owners,origin,agentToken,directory=join(tmpdir(),'mango-lab-apks'),scan=scanFile}){
  const key=(s)=>prefix+s;
  const get=async s=>{const raw=await redis.get(key(s));return raw?JSON.parse(raw):null;};
  const put=(s,v,ttl=3600)=>redis.set(key(s),JSON.stringify(v),{EX:ttl});
  async function limit(scope,max,seconds){const k=key('rate:'+scope);const n=await redis.incr(k);if(n===1)await redis.expire(k,seconds);return n<=max;}
  async function cleanAPKs(){
    await mkdir(directory,{recursive:true,mode:0o700});
    for(const name of await readdir(directory))if(/^[a-f0-9-]{36}\.apk$/.test(name)){
      const file=join(directory,name);if(Date.now()-(await stat(file)).mtimeMs>3600000)await unlink(file).catch(()=>{});
    }
  }
  if(agentToken){const cleanup=setInterval(()=>cleanAPKs().catch(()=>{}),60000);cleanup.unref();}
  async function agent(req,res,path){
    if(!agentToken||agentToken.length<32||!equal(req.headers.authorization,'Bearer '+agentToken))return json(res,401,{error:'Agent authentication required'});
    if(req.headers.origin)return json(res,403,{error:'Agent endpoint is not a browser API'});
    const frame=path.match(/^\/frame\/([a-f0-9-]{36})$/);
    if(frame&&req.method==='POST'){
      if(!await labEnabled(redis))return json(res,409,{error:'Lab disabled'});
      if(!await limit('agent:frame',360,60))return json(res,429,{error:'Frame rate limit'});
      await acceptFrame(redis,req,frame[1]);return json(res,200,{ok:true});
    }
    if(!await limit('agent',180,60))return json(res,429,{error:'Rate limit'});
    if(['/poll','/heartbeat'].includes(path)&&req.method==='POST'){
      const data=await jsonBody(req);const devices=validateDevices(data.devices);
      const report={at:Date.now(),devices,version:data.version==='2'?'2':'1',live:data.version==='2'&&data.live===true,verifyLaunch:data.version==='2'&&data.verifyLaunch===true};
      await put('agent',report,120);
      if(path==='/heartbeat')return json(res,200,{ok:true});
      if(!await labEnabled(redis))return json(res,200,{job:null});
      // Only one leased command. A lost lease is failed, never replayed (install/tap are not idempotent).
      let job=null;
      if(await redis.set(key('lease'),'1',{NX:true,EX:300})){
        for(let i=0;i<20;i++){
          const id=await redis.lPop(key('queue'));if(!id)break;
          const candidate=await get('job:'+id);if(!candidate||candidate.status!=='queued')continue;
          if(Date.now()-candidate.created>60000){await put('job:'+id,{...candidate,status:'error',error:'Команда устарела',finished:Date.now()});continue;}
          if(!devices.some(d=>d.serial===candidate.serial&&d.state==='device')){await put('job:'+id,{...candidate,status:'error',error:'Устройство отключено',finished:Date.now()});continue;}
          if(!allowed(await readPolicy(redis),owners,candidate)||
            (candidate.action==='verifyLaunch'&&!report.verifyLaunch)||
            (candidate.action==='logs'&&candidate.package&&report.version!=='2')){
            await put('job:'+id,{...candidate,status:'error',error:'Изменились права, бронь или возможности агента',finished:Date.now()});
            continue;
          }
          job={...candidate,status:'running',started:Date.now()};await put('job:'+id,job);break;
        }
        if(!job)await redis.del(key('lease'));
      }
      return json(res,200,{job,stream:await agentStream(redis,report)});
    }
    const resultMatch=path.match(/^\/result\/([a-f0-9-]{36})$/);
    if(resultMatch&&req.method==='POST'){
      const job=await get('job:'+resultMatch[1]);
      if(!job||job.status!=='running'||Date.now()-job.started>300000)return json(res,409,{error:'Lease expired'});
      const data=await jsonBody(req,12*1024*1024);
      const result={};
      if(data.ok&&job.action==='screen'){
        if(typeof data.png!=='string'||data.png.length>11*1024*1024||!/^[A-Za-z0-9+/=]+$/.test(data.png))throw Error('Invalid screen');
        const buffer=Buffer.from(data.png,'base64');
        if(buffer.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid PNG');
        const width=buffer.readUInt32BE(16),height=buffer.readUInt32BE(20);
        if(width<1||height<1||width>10000||height>10000)throw Error('Invalid dimensions');
        await put('screen:'+job.serial,{generation:job.generation||'',png:data.png,at:Date.now(),width,height},60);result.screen=true;
      }
      result.text=String(data.text||'').slice(0,64000);
      await put('job:'+job.id,{...job,status:data.ok?'done':'error',result,error:data.ok?undefined:String(data.error||'Ошибка устройства').slice(0,2000),finished:Date.now()});
      await redis.del(key('lease'));
      return json(res,200,{ok:true});
    }
    const apkMatch=path.match(/^\/apk\/([a-f0-9-]{36})$/);
    if(apkMatch&&req.method==='GET'){
      const job=await get('job:'+apkMatch[1]);
      if(!job||job.status!=='running'||job.action!=='install'||Date.now()-job.started>300000)return json(res,404,{error:'Not found'});
      if(!await labEnabled(redis)||!allowed(await readPolicy(redis),owners,job))return json(res,403,{error:'No access'});
      const meta=await get('apk:'+job.apk);if(!meta||meta.actor!==job.actor)return json(res,404,{error:'APK expired'});
      const file=join(directory,job.apk+'.apk');
      try{const s=await stat(file);res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Length':s.size,'X-APK-SHA256':meta.sha256});createReadStream(file).on('error',()=>res.destroy()).pipe(res);}catch{return json(res,404,{error:'APK unavailable'});}return;
    }
    return json(res,404,{error:'Not found'});
  }
  return async function route(req,res,url,session){
    const path=url.pathname;
    if(!path.startsWith('/lab'))return false;
    res.setHeader('Cache-Control','private, no-store');
    try{
      if(path.startsWith('/lab/agent/')){await agent(req,res,path.slice('/lab/agent'.length));return true;}
      const access=opsAccess(session,owners);
      const state=access===303?null:await readPolicy(redis);
      const admin=access===200;
      if(!admin&&!hasLabRole(state||{groups:[]},session?.sub)){if(path==='/lab'&&access===303){res.writeHead(303,{Location:'/login?next=/lab'});res.end();}else json(res,access===303?401:403,{error:'Нет доступа к Android-лаборатории'});return true;}
      const enabled=await labEnabled(redis);
      if(path==='/lab'&&req.method==='GET'&&!enabled){if(!admin){json(res,403,{error:'Лаборатория выключена'});return true;}res.writeHead(303,{Location:'/admin/configuration'});res.end();return true;}
      if((path==='/lab'||path==='/lab/guide')&&req.method==='GET'){
        res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(path==='/lab/guide'?labGuidePage():labPage(session.csrf,admin));return true;
      }
      if(req.method==='POST'&&(req.headers.origin!==origin||!equal(req.headers['x-csrf-token'],session.csrf))){json(res,403,{error:'Запрос отклонён'});return true;}
      if(!enabled&&path!=='/lab/api/status'){json(res,409,{error:'Лаборатория выключена'});return true;}
      const accessTo=serial=>permission(state,owners,session.sub,serial);
      const edit=path.match(/^\/lab\/api\/(projects|reserve|cancel)$/);
      if(edit&&req.method==='POST'){
        const report=await get('agent');
        const connected=report&&Date.now()-report.at<15000?report.devices:[];
        const candidates=connected.filter(d=>edit[1]==='projects'||d.state==='device').map(d=>d.serial);
        const next=await updatePolicy(redis,owners,session.sub,edit[1],await jsonBody(req),candidates);
        json(res,200,publicPolicy(next,session.sub,admin));return true;
      }
      if(path==='/lab/api/live'&&req.method==='POST'){
        const {serial}=await jsonBody(req);
        const id=await requestLive(redis,state,owners,session.sub,serial,await get('agent'));
        json(res,200,{id});return true;
      }
      if(path==='/lab/api/frame'&&req.method==='GET'){
        await sendFrame(redis,res,url,state,owners,session.sub);return true;
      }
      if(path==='/lab/api/status'&&req.method==='GET'){
        const report=enabled?await get('agent'):null;
        if(report)report.devices=report.devices.flatMap(d=>{
          const {role,group,control}=accessTo(d.serial);
          return role?[{...d,role,group,control}]:[];
        });
        const ids=enabled?await redis.lRange(key('history'),0,99):[];
        const jobs=(await Promise.all(ids.map(id=>get('job:'+id)))).filter(j=>{
          if(!j)return false;
          const p=accessTo(j.serial);
          return p.role&&p.generation===(j.generation||'')&&
            (j.action==='screen'||admin||(p.role==='operator'&&j.actor===session.sub));
        }).slice(0,30).map(j=>{
          delete j.actor;delete j.generation;
          if(j.action==='screen'){delete j.result;delete j.error;}
          if((j.status==='queued'&&Date.now()-j.created>60000)||(j.status==='running'&&Date.now()-j.started>300000))return {...j,status:'error',error:'Агент не выполнил команду вовремя'};return j;
        });
        json(res,200,{...publicPolicy(state,session.sub,admin),enabled,online:enabled&&!!report&&report.at<=Date.now()&&Date.now()-report.at<15000,agent:report,configured:!!agentToken,jobs});return true;
      }
      if(path==='/lab/api/screen'&&req.method==='GET'){
        const serial=url.searchParams.get('serial');if(!serialPattern.test(serial||''))throw Error('Invalid device');
        const p=accessTo(serial);
        if(!p.role){json(res,403,{error:'Нет доступа к устройству'});return true;}
        const s=await get('screen:'+serial);if(!s||p.generation!==(s.generation||'')){json(res,404,{error:'Экран ещё не получен'});return true;}
        res.writeHead(200,{'Content-Type':'image/png','X-Captured-At':String(s.at)});res.end(Buffer.from(s.png,'base64'));return true;
      }
      if(path==='/lab/api/jobs'&&req.method==='POST'){
        if(!enabled){json(res,409,{error:'Лаборатория выключена в конфигурации'});return true;}
        if(!await limit('commands:'+session.sub,90,60)){json(res,429,{error:'Слишком много команд'});return true;}
        const job=validateCommand(await jsonBody(req));
        const p=accessTo(job.serial);
        if(!p.role||(job.action!=='screen'&&p.role!=='operator')){json(res,403,{error:'Недостаточно прав'});return true;}
        if(job.action!=='screen'&&!p.control){json(res,409,{error:'Телефон забронирован другим оператором'});return true;}
        job.generation=p.generation;
        const report=await get('agent');
        if(job.action==='verifyLaunch'&&!report?.verifyLaunch){json(res,409,{error:'Обновите агент лаборатории'});return true;}
        if(job.action==='logs'&&job.package&&report?.version!=='2'){
          json(res,409,{error:'Для фильтра нужен обновлённый агент'});return true;
        }
        if(!report||Date.now()-report.at>15000||!report.devices.some(d=>d.serial===job.serial&&d.state==='device')){json(res,409,{error:'Телефон или агент недоступен'});return true;}
        if(job.action==='install'&&(await get('apk:'+job.apk))?.actor!==session.sub)throw Error('APK устарел. Загрузите заново');
        if(await redis.lLen(key('queue'))>=10){json(res,429,{error:'Очередь заполнена'});return true;}
        await put('job:'+job.id,{...job,actor:session.sub});await redis.rPush(key('queue'),job.id);await redis.expire(key('queue'),120);
        await redis.lPush(key('history'),job.id);await redis.lTrim(key('history'),0,99);await redis.expire(key('history'),86400);
        json(res,202,{id:job.id});return true;
      }
      if(path==='/lab/api/apk'&&req.method==='POST'){
        if(!enabled){json(res,409,{error:'Лаборатория выключена в конфигурации'});return true;}
        if(!agentToken){json(res,409,{error:'Агент не настроен'});return true;}
        if(!admin&&!state.groups.some(g=>g.members.some(m=>m.sub===session.sub&&m.role==='operator'))){
          json(res,403,{error:'Нужна роль оператора'});return true;
        }
        const length=Number(req.headers['content-length']);
        if(!Number.isInteger(length)||length<4||length>maxAPK){json(res,413,{error:'APK: максимум 150 МБ'});return true;}
        if(!await redis.set(key('upload-lock'),'1',{NX:true,EX:180})){json(res,429,{error:'Другая загрузка ещё выполняется'});return true;}
        let file,handle;
        try{
          await cleanAPKs();
          if((await readdir(directory)).length>=5)throw Error('Достигнут лимит APK. Файлы удаляются через час');
          const id=randomUUID();file=join(directory,id+'.apk');handle=await open(file,'wx',0o600);
          const hash=createHash('sha256');let size=0,header=Buffer.alloc(0);
          for await(const part of req){size+=part.length;if(size>maxAPK)throw Error('APK слишком большой');if(header.length<4)header=Buffer.concat([header,part.subarray(0,4-header.length)]);hash.update(part);await handle.writeFile(part);}
          if(size!==length||header.toString('hex')!=='504b0304')throw Error('Ожидается APK в формате ZIP');
          await handle.close();handle=null;await scan(file);const sha256=hash.digest('hex');await put('apk:'+id,{size,sha256,actor:session.sub});file=null;json(res,201,{id,size,sha256});
        }finally{await handle?.close();if(file)await unlink(file).catch(()=>{});await redis.del(key('upload-lock'));}return true;
      }
      json(res,404,{error:'Not found'});return true;
    }catch(error){json(res,error instanceof AntivirusError?error.status:(error.labStatus||400),{error:error.message?.slice(0,250)||'Ошибка лаборатории'});return true;}
  };
}
