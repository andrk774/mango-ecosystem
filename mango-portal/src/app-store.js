import {mkdir,readFile,writeFile,rename,unlink,open,statfs} from 'node:fs/promises';
import {publicReleases} from './socialnet-releases.js';
import {scanFile} from './antivirus.js';
import {openVerifiedApk} from './apk-integrity.js';
import {createHash,randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {inflateRawSync} from 'node:zlib';
import {readManifest,compareManifests} from './apk-manifest.js';
import {join} from 'node:path';
import {equal} from './security.js';
import {opsAccess} from './ops-access.js';
import {storeAdminPage} from './app-store-view.js';


const error=(status,message)=>Object.assign(new Error(message),{status});
export function metadata(value){
 if(!value||typeof value!=='object')throw error(400,'Проверьте данные приложения.');
 const text=(key,min,max)=>{const s=value[key];if(typeof s!=='string'||s.trim().length<min||s.trim().length>max||/[\u0000-\u001f]/.test(s))throw error(400,'Проверьте поле '+key+'.');return s.trim()};
 const id=text('id',2,40);if(!/^[a-z][a-z0-9-]+$/.test(id))throw error(400,'Код приложения: латинские буквы, цифры и дефис.');
 if(typeof value.published!=='boolean')throw error(400,'Укажите видимость приложения.');
 return {id,title:text('title',1,70),version:text('version',0,40),description:text('description',1,280),published:value.published};
}
// Inspect bounded ZIP directory and the Android binary manifest header. No extraction/execution.
// This validates structure, not the publisher's signature or absence of malicious code.
export async function inspectApk(path,{details=false}={}){
 const f=await open(path,'r');
 try{
  const size=(await f.stat()).size;if(size<128)throw error(400,'Размер APK недопустим.');
  const tail=Buffer.alloc(Math.min(size,65557));await f.read(tail,0,tail.length,size-tail.length);
  let pos=-1;for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){pos=i;break;}
  if(pos<0)throw error(400,'Файл не является корректным APK.');
  if(tail.readUInt16LE(pos+4)||tail.readUInt16LE(pos+6))throw error(400,'Многотомные архивы не поддерживаются.');
  const count=tail.readUInt16LE(pos+10),bytes=tail.readUInt32LE(pos+12),offset=tail.readUInt32LE(pos+16);
  if(!count||count===65535||bytes>16*1024*1024||offset+bytes>size-tail.length+pos)throw error(400,'Некорректный каталог APK.');
  const directory=Buffer.alloc(bytes);await f.read(directory,0,bytes,offset);let p=0,manifest=false,parsed;
  for(let n=0;n<count;n++){
   if(p+46>bytes||directory.readUInt32LE(p)!==0x02014b50)throw error(400,'Повреждён каталог APK.');
   const len=directory.readUInt16LE(p+28),extra=directory.readUInt16LE(p+30),comment=directory.readUInt16LE(p+32);
   if(p+46+len+extra+comment>bytes)throw error(400,'Повреждён каталог APK.');
   const name=directory.toString('utf8',p+46,p+46+len);
   if(name==='AndroidManifest.xml'){
    if(manifest||directory.readUInt16LE(p+8)&1||directory.readUInt32LE(p+24)>4*1024*1024)throw error(400,'Некорректный AndroidManifest.xml.');
    const localOffset=directory.readUInt32LE(p+42),compressed=directory.readUInt32LE(p+20);
    const header=Buffer.alloc(30);await f.read(header,0,30,localOffset);
    if(header.readUInt32LE(0)!==0x04034b50||localOffset+30+header.readUInt16LE(26)+header.readUInt16LE(28)+compressed>offset)throw error(400,'Повреждён AndroidManifest.xml.');
    if(details){
     const method=directory.readUInt16LE(p+10),length=directory.readUInt32LE(p+24);
     if(compressed>4*1024*1024||![0,8].includes(method))throw error(400,'Сжатие манифеста APK не поддерживается.');
     const packed=Buffer.alloc(compressed);await f.read(packed,0,compressed,localOffset+30+header.readUInt16LE(26)+header.readUInt16LE(28));
     let xml;try{xml=method===8?inflateRawSync(packed,{maxOutputLength:4*1024*1024}):packed}catch{throw error(400,'Повреждён манифест APK.');}
     if(xml.length!==length)throw error(400,'Размер манифеста APK не совпадает.');parsed=readManifest(xml);
    }
    manifest=true;
   }
   p+=46+len+extra+comment;
  }
  if(!manifest)throw error(400,'В APK отсутствует AndroidManifest.xml.');
  return details?parsed:size;
 }finally{await f.close()}
}
export function createStore({directory,owners,origin,updateOrigin='https://social.mangoecosystem.ru',scan=scanFile}){
 const index=join(directory,'catalog.json'),files=join(directory,'files');
 const releases=join(directory,'socialnet-releases','published');
 const visible=async()=>publicReleases(releases,await load());
 let busy=false;
 async function load(){try{const data=JSON.parse(await readFile(index,'utf8'));if(data.schema!==1||!Array.isArray(data.apps)||typeof data.enabled!=='boolean')throw Error('Invalid catalog');return data}catch(e){if(e.code==='ENOENT')return {schema:1,enabled:false,apps:[]};throw e}}
 async function save(data){await mkdir(directory,{recursive:true});const tmp=index+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,JSON.stringify(data,null,2),{mode:0o600});await rename(tmp,index)}finally{await unlink(tmp).catch(()=>{})}}
 const references=(data,sha)=>data.apps.some(a=>a.sha256===sha)||Object.values(data.updates||{}).some(a=>a.sha256===sha);
 const publicApp=a=>({id:a.id,title:a.title,version:a.version,description:a.description,size:a.size,sha256:a.sha256,updatedAt:a.updatedAt,url:'/apps/download/'+a.id+'/'+a.sha256+'.apk'});
 async function catalog(){const d=await visible();return {enabled:d.enabled,apps:d.enabled?d.apps.filter(a=>a.published).map(publicApp):[]}}
 const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))};
 async function smallBody(req){let s='';for await(const c of req){s+=c;if(Buffer.byteLength(s)>8192)throw error(413,'Запрос слишком большой.')}try{return JSON.parse(s)}catch{throw error(400,'Некорректный запрос.')}}
 async function sendApk(req,res,app,attachment=false){
  const file=join(app.source==='socialnet'?releases:files,app.sha256+'.apk');
  const size=app.size;
  const tag='"'+app.sha256+'"';
  let start=0,end=size-1,status=200;
  if(req.headers.range&&(!req.headers['if-range']||req.headers['if-range']===tag)){
   const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
   if(match?.[1]){
    start=Number(match[1]);
    if(match[2])end=Math.min(Number(match[2]),end);
   }else if(match?.[2]){
    start=Math.max(0,size-Number(match[2]));
   }else start=size;
   if(start>end){
    res.writeHead(416,{'Content-Range':'bytes */'+size,'Accept-Ranges':'bytes','Cache-Control':'no-store'});
    res.end();return true;
   }
   status=206;
  }
  const apk=await openVerifiedApk(file,app);
  try{
  res.writeHead(status,{
   'Content-Type':'application/vnd.android.package-archive','Content-Length':end-start+1,
   'Accept-Ranges':'bytes','ETag':tag,'Cache-Control':'private, no-store',
   ...(attachment?{'Content-Disposition':'attachment; filename="'+app.id+'-'+app.sha256.slice(0,10)+'.apk"'}:{}),
   ...(status===206?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})
  });
  if(req.method==='HEAD')res.end();else await pipeline(apk.createReadStream({start,end}),res);
  }finally{await apk.close()}
  return true;
 }
 async function route(req,res,url,session){
  const path=url.pathname;
  if(!['/admin/apps','/api/apps','/api/apps/admin','/api/apps/admin/settings','/api/apps/admin/upload','/api/apps/admin/delete'].includes(path)&&!path.startsWith('/apps/download/')&&!path.startsWith('/static/downloads/android/'))return false;
  try{
   if(path.startsWith('/static/downloads/android/')&&['GET','HEAD'].includes(req.method)){
    const data=await visible();const channel=/^\/static\/downloads\/android\/(debug|release)\.json$/.exec(path);
    if(channel){const app=data.updates?.[channel[1]];if(!app)throw error(404,'Обновления пока не опубликованы.');
     res.setHeader('Cache-Control','no-store');json(res,200,{packageName:app.android.packageName,versionCode:app.android.versionCode,versionName:app.android.versionName,minSdk:app.android.minSdk,size:app.size,sha256:app.sha256,notes:app.description,url:updateOrigin+'/static/downloads/android/'+app.sha256+'.apk'});return true}
    const match=/^\/static\/downloads\/android\/([a-f0-9]{64})\.apk$/.exec(path);
    const app=match&&Object.values(data.updates||{}).find(a=>a.sha256===match[1]);if(!app)throw error(404,'Обновление не найдено.');
    return await sendApk(req,res,app);
   }
   if(path==='/api/apps'&&req.method==='GET'){json(res,200,await catalog());return true}
   if(path.startsWith('/apps/download/')&&['GET','HEAD'].includes(req.method)){
    const match=/^\/apps\/download\/([a-z][a-z0-9-]{1,39})\/([a-f0-9]{64})\.apk$/.exec(path);
    const d=await visible(),app=match&&d.apps.find(a=>a.id===match[1]&&a.sha256===match[2]&&a.published);
    if(!app)throw error(404,'Приложение не найдено.');
    return await sendApk(req,res,app,true);
   }
   const access=opsAccess(session,owners);
   if(access!==200){if(access===303&&path==='/admin/apps'){res.writeHead(303,{Location:'/login?next=/admin/apps'});res.end()}else json(res,access===303?401:403,{error:'Доступ только администратору каталога.'});return true}
   if(path==='/admin/apps'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(storeAdminPage(session.csrf));return true}
   if(path==='/api/apps/admin'&&req.method==='GET'){json(res,200,await visible());return true}
   if(req.method!=='POST')throw error(405,'Метод не поддерживается.');
   if(req.headers.origin!==origin||!equal(req.headers['x-csrf-token'],session.csrf))throw error(403,'Сеанс изменился. Обновите страницу.');
   if(busy)throw error(409,'Другая загрузка ещё выполняется. Повторите после её завершения.');
   busy=true;
   try{
    const data=await load();
    if(path==='/api/apps/admin/settings'){
     const body=await smallBody(req);if(typeof body.enabled!=='boolean')throw error(400,'Некорректная настройка.');
     data.enabled=body.enabled;await save(data);json(res,200,{enabled:data.enabled});
    }else if(path==='/api/apps/admin/delete'){
     const body=await smallBody(req);
     if((await visible()).apps.some(a=>a.id===body.id&&a.source==='socialnet'))throw error(409,'Активная версия опубликована из SocialNet.');
     const app=data.apps.find(a=>a.id===body.id);if(!app)throw error(404,'Приложение не найдено.');
     data.apps=data.apps.filter(a=>a.id!==body.id);
     for(const [channel,release] of Object.entries(data.updates||{})){if(release.id===app.id)delete data.updates[channel]}
     await save(data);
     if(!references(data,app.sha256))await unlink(join(files,app.sha256+'.apk')).catch(()=>{});
     json(res,200,{ok:true});
    }else if(path==='/api/apps/admin/upload'){
     let input;try{input=JSON.parse(decodeURIComponent(req.headers['x-app-metadata']||''))}catch{throw error(400,'Проверьте данные приложения.')}
     const m=metadata(input);
     const currentView=await visible();
     const managed=currentView.apps.find(a=>a.id===m.id&&a.source==='socialnet');
     if(managed&&!m.published)throw error(409,'Сохраните черновик в админке SocialNet.');
     if(data.apps.length>=30&&!data.apps.some(a=>a.id===m.id))throw error(400,'В каталоге уже 30 приложений.');

     await mkdir(files,{recursive:true});const fs=await statfs(files),available=fs.bavail*fs.bsize-256*1024*1024;
     const tmp=join(files,randomUUID()+'.upload'),h=createHash('sha256');let size=0;
     const f=await open(tmp,'wx',0o600);
     try{
      for await(const chunk of req){size+=chunk.length;if(size>available)throw error(413,'Хранилище APK заполнено. Удалите ненужный выпуск.');h.update(chunk);await f.writeFile(chunk)}
      // APK archives need the daemon's 180-second scan budget plus transfer/queue time.
      await f.sync();await f.close();const sha256=h.digest('hex');
      await scan(tmp,{timeout:240000,expectedSha256:sha256});const android=await inspectApk(tmp,{details:true});
      const previous=data.apps.find(a=>a.id===m.id);
      const publishedBaseline=previous?.publishedBaseline||(previous?.published&&previous.android?{android:previous.android,sha256:previous.sha256}:null);
      if(previous?.android){
       if(previous.android.packageName!==android.packageName||previous.android.channel!==android.channel)throw error(400,'Для другого приложения или канала создайте отдельную карточку.');
       if(m.published&&(android.versionCode<previous.android.versionCode||(android.versionCode===previous.android.versionCode&&sha256!==previous.sha256)))throw error(409,'Увеличьте versionCode: эта версия уже сохранена или новее загружаемой.');
      }
      if(m.published&&publishedBaseline&&(android.versionCode<publishedBaseline.android.versionCode||(android.versionCode===publishedBaseline.android.versionCode&&sha256!==publishedBaseline.sha256)))throw error(409,'Увеличьте versionCode: эта версия уже опубликована или новее загружаемой.');
      if(managed&&(android.packageName!==managed.android.packageName||android.channel!==managed.android.channel))throw error(409,'Карточка принадлежит каналу SocialNet.');
      const app={...m,android,manifestChanges:compareManifests(previous?.android||managed?.android,android),version:android.versionName||m.version,size,sha256,updatedAt:new Date().toISOString()};
      if(m.published)app.publishedBaseline={android,sha256};
      else if(publishedBaseline)app.publishedBaseline=publishedBaseline;
      if(!app.version)throw error(400,'Укажите версию: в APK она задана ссылкой на ресурс.');
      if(android.packageName==='com.socialnet.mobile'){
       if(!android.versionName)throw error(400,'Для обновлений SocialNet нужен APK с versionName.');
       if(previous?.android&&(previous.android.packageName!==android.packageName||previous.android.channel!==android.channel))throw error(400,'Для другого приложения или канала создайте отдельную карточку.');
       if(m.published){const current=(await visible()).updates?.[android.channel];
        if(current?.source==='socialnet'&&m.id!==current.id)throw error(409,'Используйте существующую карточку канала SocialNet.');
        if(current&&(android.versionCode<current.android.versionCode||(android.versionCode===current.android.versionCode&&sha256!==current.sha256)))throw error(409,'Увеличьте versionCode: эта версия уже опубликована или новее загружаемой.');
        data.updates={...data.updates,[android.channel]:app};
       }
      }else if(previous?.android?.packageName==='com.socialnet.mobile')throw error(400,'В карточку SocialNet нельзя загрузить другое приложение.');
      await rename(tmp,join(files,sha256+'.apk'));
      data.apps=data.apps.filter(a=>a.id!==m.id);data.apps.push(app);await save(data);
      if(previous&&previous.sha256!==sha256&&!references(data,previous.sha256))await unlink(join(files,previous.sha256+'.apk')).catch(()=>{});
      json(res,201,app);
     }finally{await f.close().catch(()=>{});await unlink(tmp).catch(()=>{})}
    }else throw error(404,'Страница не найдена.');
   }finally{busy=false}
  }catch(e){if(!res.headersSent)json(res,e.status||503,{error:e.status?e.message:'Не удалось выполнить операцию. Попробуйте позже.'});else res.destroy()}
  return true;
 }
 return {route,catalog};
}
