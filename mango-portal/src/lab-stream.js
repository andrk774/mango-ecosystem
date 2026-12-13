import {randomUUID} from 'node:crypto';
import {failure,permission} from './lab-policy.js';

const leaseKey='mango:portal:lab:live';
const frameKey=id=>leaseKey+':frame:'+id;
const getLease=async redis=>JSON.parse(await redis.get(leaseKey)||'null');
const renew="if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('EXPIRE',KEYS[1],7) end return 0";
export async function requestLive(redis,state,owners,sub,serial,report){
  const p=permission(state,owners,sub,serial);
  if(!p.role)throw failure(403,'Нет доступа к устройству');
  if(!report?.live||Date.now()-report.at>15000||!report.devices.some(d=>d.serial===serial&&d.state==='device'))
    throw failure(409,'Видеопоток недоступен');
  const desired={id:randomUUID(),serial,generation:p.generation};
  if(await redis.set(leaseKey,JSON.stringify(desired),{NX:true,EX:7}))return desired.id;
  const active=await getLease(redis);
  if(!active||active.serial!==serial||active.generation!==p.generation)
    throw failure(409,'Агент передаёт другой экран');
  if(!await redis.eval(renew,{keys:[leaseKey],arguments:[JSON.stringify(active)]}))
    throw failure(409,'Сеанс экрана завершён');
  return active.id;
}
export async function agentStream(redis,report){
  if(!report.live)return null;
  const active=await getLease(redis);
  return active&&report.devices.some(d=>d.serial===active.serial&&d.state==='device')
    ? {id:active.id,serial:active.serial}:null;
}
export async function acceptFrame(redis,req,id){
  const length=Number(req.headers['content-length']);
  if(req.headers['content-type']!=='image/jpeg'||!Number.isSafeInteger(length)||length<4||length>512*1024)
    throw failure(400,'Invalid frame');
  const active=await getLease(redis);
  if(!active||active.id!==id)throw failure(409,'Stream expired');
  const parts=[];
  let n=0;
  for await(const part of req){
    n+=part.length;
    if(n>length)throw failure(413,'Invalid frame size');
    parts.push(part);
  }
  const bytes=Buffer.concat(parts);
  if(n!==length||bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(n-2)!==0xffd9)
    throw failure(400,'Invalid JPEG');
  // One short-lived frame shared between portal and the separate Mango ID console.
  await redis.set(frameKey(id),randomUUID()+bytes.toString('base64'),{EX:4});
}
export async function sendFrame(redis,res,url,state,owners,sub){
  const serial=url.searchParams.get('serial');
  const p=permission(state,owners,sub,serial);
  if(!p.role)throw failure(403,'Нет доступа к устройству');
  const active=await getLease(redis);
  if(!active||active.serial!==serial||active.generation!==p.generation||active.id!==url.searchParams.get('id'))
    throw failure(409,'Сеанс экрана завершён');
  const frame=await redis.get(frameKey(active.id));
  if(!frame||frame.slice(0,36)===url.searchParams.get('after')){
    res.writeHead(204);res.end();return;
  }
  res.writeHead(200,{'Content-Type':'image/jpeg','X-Frame-Id':frame.slice(0,36),'X-Content-Type-Options':'nosniff'});
  res.end(Buffer.from(frame.slice(36),'base64'));
}
