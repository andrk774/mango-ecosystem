// Read only the two public indexes, never SocialNet's pending files or private configuration.
import {readFile,stat} from 'node:fs/promises';
import {join} from 'node:path';

export async function publicReleases(directory,catalog) {
 const apps=[...catalog.apps], updates={...catalog.updates};
 for(const channel of ['release','debug']){
  let manifest;
  try{
   const path=join(directory,channel+'.json');
   if((await stat(path)).size>65536)throw Error('Oversized release');
   manifest=JSON.parse(await readFile(path,'utf8'));
  }catch(e){if(e.code==='ENOENT')continue;throw e}
  const {packageName,versionCode,versionName,minSdk,size,sha256,notes,updatedAt}=manifest;
  if(packageName!=='com.socialnet.mobile'||manifest.channel!==channel||
    !Number.isSafeInteger(versionCode)||versionCode<=0||!Number.isSafeInteger(minSdk)||minSdk<1||
    typeof versionName!=='string'||!versionName.trim()||versionName.length>80||
    typeof notes!=='string'||notes.length>560||!Number.isSafeInteger(size)||size<=0||
    typeof sha256!=='string'||!/^[0-9a-f]{64}$/.test(sha256))throw Error('Bad published SocialNet metadata');
  const previous=updates[channel];
  if(previous&&previous.android.versionCode>=versionCode)continue;
  const id=previous?.id||(channel==='debug'?'socialnet-debug':'socialnet');
  const index=apps.findIndex(a=>a.id===id);
  const old=apps[index];
  if(old&&(old.android?.packageName!==packageName||old.android?.channel!==channel))throw Error('Conflicting app card');
  const file=await stat(join(directory,sha256+'.apk'));
  if(!file.isFile()||file.size!==size)throw Error('Incomplete published SocialNet APK');
  const item={id,title:old?.title||(channel==='debug'?'SocialNet · тестовая':'SocialNet'),
   version:versionName,description:notes,size,sha256,updatedAt,published:true,
   source:'socialnet',android:{packageName,versionName,versionCode,minSdk,channel}};
  updates[channel]=item;
  if(index<0)apps.push(item);else apps[index]=item;
 }
 return {...catalog,apps,updates};
}
