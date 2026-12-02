import {mkdir,readFile,writeFile,rename,unlink,open,readdir,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {join} from 'node:path';
import {equal} from './security.js';
import {opsAccess} from './ops-access.js';
import {storeAdminPage} from './app-store-view.js';

export const MAX_APK=256*1024*1024;
const MAX_STORAGE=2*1024*1024*1024;
const error=(status,message)=>Object.assign(new Error(message),{status});
export function metadata(value){
 if(!value||typeof value!=='object')throw error(400,'Проверьте данные приложения.');
 const text=(key,min,max)=>{const s=value[key];if(typeof s!=='string'||s.trim().length<min||s.trim().length>max||/[\u0000-\u001f]/.test(s))throw error(400,'Проверьте поле '+key+'.');return s.trim()};
 const id=text('id',2,40);if(!/^[a-z][a-z0-9-]+$/.test(id))throw error(400,'Код приложения: латинские буквы, цифры и дефис.');
 if(typeof value.published!=='boolean')throw error(400,'Укажите видимость приложения.');
 return {id,title:text('title',1,70),version:text('version',1,40),description:text('description',1,280),published:value.published};
}
// Inspect bounded ZIP directory and the Android binary manifest header. No extraction/execution.
// This validates structure, not the publisher's signature or absence of malicious code.
export async function inspectApk(path){
 const f=await open(path,'r');
 try{
  const size=(await f.stat()).size;if(size<128||size>MAX_APK)throw error(400,'Размер APK недопустим.');
  const tail=Buffer.alloc(Math.min(size,65557));await f.read(tail,0,tail.length,size-tail.length);
  let pos=-1;for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){pos=i;break;}
  if(pos<0)throw error(400,'Файл не является корректным APK.');
  if(tail.readUInt16LE(pos+4)||tail.readUInt16LE(pos+6))throw error(400,'Многотомные архивы не поддерживаются.');
  const count=tail.readUInt16LE(pos+10),bytes=tail.readUInt32LE(pos+12),offset=tail.readUInt32LE(pos+16);
  if(!count||count===65535||bytes>16*1024*1024||offset+bytes>size-tail.length+pos)throw error(400,'Некорректный каталог APK.');
  const directory=Buffer.alloc(bytes);await f.read(directory,0,bytes,offset);let p=0,manifest=false;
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
    // Only presence/size/local ZIP header are checked; manifest may be deflated.
    manifest=true;
   }
   p+=46+len+extra+comment;
  }
  if(!manifest)throw error(400,'В APK отсутствует AndroidManifest.xml.');
  return size;
 }finally{await f.close()}
}
export function createStore({directory,owners,origin}){
 const index=join(directory,'catalog.json'),files=join(directory,'files');
 let busy=false;
 async function load(){try{const data=JSON.parse(await readFile(index,'utf8'));if(data.schema!==1||!Array.isArray(data.apps)||typeof data.enabled!=='boolean')throw Error('Invalid catalog');return data}catch(e){if(e.code==='ENOENT')return {schema:1,enabled:false,apps:[]};throw e}}
 async function save(data){await mkdir(directory,{recursive:true});const tmp=index+'.'+randomUUID()+'.tmp';try{await writeFile(tmp,JSON.stringify(data,null,2),{mode:0o600});await rename(tmp,index)}finally{await unlink(tmp).catch(()=>{})}}
 const publicApp=a=>({id:a.id,title:a.title,version:a.version,description:a.description,size:a.size,sha256:a.sha256,updatedAt:a.updatedAt,url:'/apps/download/'+a.id+'/'+a.sha256+'.apk'});
 async function catalog(){const d=await load();return {enabled:d.enabled,apps:d.enabled?d.apps.filter(a=>a.published).map(publicApp):[]}}
 const json=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value))};
 async function smallBody(req){let s='';for await(const c of req){s+=c;if(Buffer.byteLength(s)>8192)throw error(413,'Запрос слишком большой.')}try{return JSON.parse(s)}catch{throw error(400,'Некорректный запрос.')}}
 async function route(req,res,url,session){
  const path=url.pathname;
  if(!['/admin/apps','/api/apps','/api/apps/admin','/api/apps/admin/settings','/api/apps/admin/upload','/api/apps/admin/delete'].includes(path)&&!path.startsWith('/apps/download/'))return false;
  try{
   if(path==='/api/apps'&&req.method==='GET'){json(res,200,await catalog());return true}
   if(path.startsWith('/apps/download/')&&['GET','HEAD'].includes(req.method)){
    const match=/^\/apps\/download\/([a-z][a-z0-9-]{1,39})\/([a-f0-9]{64})\.apk$/.exec(path);
    const d=await load(),app=match&&d.apps.find(a=>a.id===match[1]&&a.sha256===match[2]&&a.published);
    if(!app)throw error(404,'Приложение не найдено.');
    const file=join(files,app.sha256+'.apk');const size=(await stat(file)).size;
    let start=0,end=size-1,status=200;
    if(req.headers.range){const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);if(!m||Number(m[1])>=size||(m[2]&&Number(m[2])<Number(m[1]))){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return true}start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),size-1):size-1;status=206}
    res.writeHead(status,{'Content-Type':'application/vnd.android.package-archive','Content-Length':end-start+1,'Content-Disposition':'attachment; filename="'+app.id+'-'+app.sha256.slice(0,10)+'.apk"','Accept-Ranges':'bytes','Cache-Control':'private, no-store',...(status===206?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})});
    if(req.method==='HEAD')res.end();else await pipeline(createReadStream(file,{start,end}),res);
    return true;
   }
   const access=opsAccess(session,owners);
   if(access!==200){if(access===303&&path==='/admin/apps'){res.writeHead(303,{Location:'/login?next=/admin/apps'});res.end()}else json(res,access===303?401:403,{error:'Доступ только администратору каталога.'});return true}
   if(path==='/admin/apps'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(storeAdminPage(session.csrf));return true}
   if(path==='/api/apps/admin'&&req.method==='GET'){json(res,200,await load());return true}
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
     const body=await smallBody(req),app=data.apps.find(a=>a.id===body.id);if(!app)throw error(404,'Приложение не найдено.');
     data.apps=data.apps.filter(a=>a.id!==body.id);await save(data);
     if(!data.apps.some(a=>a.sha256===app.sha256))await unlink(join(files,app.sha256+'.apk')).catch(()=>{});
     json(res,200,{ok:true});
    }else if(path==='/api/apps/admin/upload'){
     let input;try{input=JSON.parse(decodeURIComponent(req.headers['x-app-metadata']||''))}catch{throw error(400,'Проверьте данные приложения.')}
     const m=metadata(input);
     if(data.apps.length>=30&&!data.apps.some(a=>a.id===m.id))throw error(400,'В каталоге уже 30 приложений.');
     if(req.headers['content-length']&&Number(req.headers['content-length'])>MAX_APK)throw error(413,'Максимальный размер APK — 256 МБ.');
     await mkdir(files,{recursive:true});let used=0;for(const file of await readdir(files))used+=(await stat(join(files,file))).size;
     const tmp=join(files,randomUUID()+'.upload'),h=createHash('sha256');let size=0;
     const f=await open(tmp,'wx',0o600);
     try{
      for await(const chunk of req){size+=chunk.length;if(size>MAX_APK)throw error(413,'Максимальный размер APK — 256 МБ.');if(used+size>MAX_STORAGE)throw error(413,'Хранилище APK заполнено. Удалите ненужный выпуск.');h.update(chunk);await f.writeFile(chunk)}
      await f.sync();await f.close();await inspectApk(tmp);
      const sha256=h.digest('hex'),previous=data.apps.find(a=>a.id===m.id);
      const app={...m,size,sha256,updatedAt:new Date().toISOString()};
      await rename(tmp,join(files,sha256+'.apk'));
      data.apps=data.apps.filter(a=>a.id!==m.id);data.apps.push(app);await save(data);
      if(previous&&previous.sha256!==sha256&&!data.apps.some(a=>a.sha256===previous.sha256))await unlink(join(files,previous.sha256+'.apk')).catch(()=>{});
      json(res,201,app);
     }finally{await f.close().catch(()=>{});await unlink(tmp).catch(()=>{})}
    }else throw error(404,'Страница не найдена.');
   }finally{busy=false}
  }catch(e){if(!res.headersSent)json(res,e.status||503,{error:e.status?e.message:'Не удалось выполнить операцию. Попробуйте позже.'});else res.destroy()}
  return true;
 }
 return {route,catalog};
}
