import {createConnection} from 'node:net';
import {createReadStream,constants} from 'node:fs';
import {createHash} from 'node:crypto';
import {lstat} from 'node:fs/promises';

export class AntivirusError extends Error {
 constructor(status,message){super(message);this.status=status;}
}
const unavailable=()=>new AntivirusError(503,'Антивирусная проверка недоступна. Повторите загрузку позже.');
let active=0;

// Configuration belongs to the operator, never to an upload or request URL.
export async function scanFile(file,{env=process.env,timeout=45000,maxBytes=1024**3,expectedSha256}={}){
 const mode=env.MANGO_ANTIVIRUS_MODE||'required';
 if(mode==='disabled'&&['TEST','LOCAL'].includes(env.MANGO_ENV))return;
 if(mode!=='required')throw unavailable();
 const host=env.MANGO_ANTIVIRUS_HOST||'mango-antivirus';
 const port=Number(env.MANGO_ANTIVIRUS_PORT||3310);
 if(!host||!Number.isInteger(port)||port<1||port>65535||active>=2)throw unavailable();
 active++;
 try{
  const info=await lstat(file,{bigint:true});
  const hash=createHash('sha256');
  if(!info.isFile()||info.isSymbolicLink())throw unavailable();
  if(info.size>maxBytes)throw new AntivirusError(413,'Файл превышает лимит антивирусной проверки.');
  await new Promise((resolve,reject)=>{
   const socket=createConnection({host,port});
   const stream=createReadStream(file,{flags:constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK,highWaterMark:64*1024});
   let settled=false,response=Buffer.alloc(0),sent=false,total=0;
   const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);stream.destroy();socket.destroy();error?reject(error):resolve();};
   const timer=setTimeout(()=>finish(unavailable()),timeout);
   socket.on('error',()=>finish(unavailable()));
   stream.on('error',()=>finish(unavailable()));
   socket.on('end',()=>finish(unavailable()));
   socket.on('close',()=>{if(!settled)finish(unavailable());});
   socket.on('data',chunk=>{
    response=Buffer.concat([response,chunk]);
    if(response.length>4096)return finish(unavailable());
    const end=response.indexOf(0);if(end<0)return;
    if(end!==response.length-1)return finish(unavailable());
    const value=response.subarray(0,end).toString('utf8');
    if(value==='stream: OK'&&sent)finish();
    else if(/^stream: Heuristics\.Limits\.Exceeded(?:\.[A-Za-z0-9_]+)* FOUND$/.test(value))finish(new AntivirusError(503,'Антивирус не завершил проверку в пределах лимитов. Файл не опубликован.'));
    else if(/^stream: .+ FOUND$/.test(value))finish(new AntivirusError(422,'Файл не прошёл антивирусную проверку.'));
    else finish(unavailable());
   });
   const write=data=>new Promise((ok,fail)=>socket.write(data,error=>error?fail(error):ok()));
   socket.once('connect',async()=>{
    try{
     await write(Buffer.from('zINSTREAM\0'));
     for await(const chunk of stream){
      if(settled)return;total+=chunk.length;
      if(total>maxBytes||total>info.size)throw unavailable();
      hash.update(chunk);
      const size=Buffer.alloc(4);size.writeUInt32BE(chunk.length);
      await write(size);await write(chunk);
     }
     if(BigInt(total)!==info.size||!total)throw unavailable();
     if(expectedSha256!==undefined&&hash.digest('hex')!==expectedSha256)throw unavailable();
     sent=true;await write(Buffer.alloc(4));
    }catch{finish(unavailable());}
   });
  });
  const after=await lstat(file,{bigint:true});
  if(['ino','dev','size','ctimeNs','mtimeNs'].some(k=>info[k]!==after[k]))throw unavailable();
 }catch(error){throw error instanceof AntivirusError?error:unavailable();}
 finally{active--;}
}
