import {constants} from 'node:fs';
import {open} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const unavailable=()=>Object.assign(new Error('Проверка целостности APK не пройдена. Повторите попытку позже.'),{status:503});
const verified=new Map();
const pending=new Map();
const key=s=>[s.dev,s.ino,s.size,s.ctimeNs,s.mtimeNs].join(':');

// Store objects are immutable, replaced via rename. Revalidate on inode or metadata
// changes, and read ranges from the same open file that passed validation.
async function check(file,identity,expected){
 const h=createHash('sha256');
 const buf=Buffer.alloc(128*1024);
 let offset=0;
 while(offset<expected.size){
  const {bytesRead}=await file.read(buf,0,Math.min(buf.length,expected.size-offset),offset);
  if(!bytesRead)throw unavailable();
  offset+=bytesRead;
  h.update(buf.subarray(0,bytesRead));
 }
 if(h.digest('hex')!==expected.sha256||identity!==key(await file.stat({bigint:true})))throw unavailable();
 if(verified.size>=64)verified.delete(verified.keys().next().value);
 verified.set(identity,expected.sha256);
}

export async function openVerifiedApk(path,expected){
 let file;
 try{
  if(!Number.isSafeInteger(expected.size)||expected.size<1||!/^[a-f0-9]{64}$/.test(expected.sha256))throw unavailable();
  file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  const meta=await file.stat({bigint:true});
  if(!meta.isFile()||meta.size!==BigInt(expected.size))throw unavailable();
  const identity=key(meta);
  if(verified.get(identity)!==expected.sha256){
   if(!pending.has(identity)){
    if(pending.size>=3)throw unavailable();
    pending.set(identity,check(file,identity,expected).finally(()=>pending.delete(identity)));
   }
   await pending.get(identity);
   if(verified.get(identity)!==expected.sha256||identity!==key(await file.stat({bigint:true})))throw unavailable();
  }
  return file;
 }catch{
  if(file)await file.close().catch(()=>{});
  throw unavailable();
 }
}
