// Bounded Android binary XML reader. Layout: AOSP androidfw/ResourceTypes.h.
// Reads metadata only; does not execute APK code or verify signing certificates.
export function readManifest(b){
 const fail=()=>{throw Object.assign(Error('Не удалось прочитать AndroidManifest.xml APK.'),{status:400})};
 const need=(at,size,end=b.length)=>{if(at<0||size<0||at+size>end)fail()};
 const u16=at=>{need(at,2);return b.readUInt16LE(at)},u32=at=>{need(at,4);return b.readUInt32LE(at)};
 if(b.length>4*1024*1024||u16(0)!==3||u16(2)!==8||u32(4)!==b.length)fail();
 let strings=null,depth=0,filter=null;const elements=[],permissions=new Set(),links=new Map();const result={minSdk:1,debuggable:false};
 for(let p=8;p<b.length;){
  need(p,8);const type=u16(p),header=u16(p+2),size=u32(p+4),end=p+size;
  if(header<8||size<header||end>b.length)fail();
  if(type===1){
   if(strings||header<28)fail();const count=u32(p+8),styles=u32(p+12),utf8=!!(u32(p+16)&256),start=p+u32(p+20),styleStart=u32(p+24);
   const stringEnd=styleStart?p+styleStart:end;
   if(count>65536||start<p+header+4*(count+styles)||stringEnd> end||stringEnd<start)fail();
   need(p+header,4*(count+styles),end);strings=[];
   for(let i=0;i<count;i++){
    let at=start+u32(p+header+4*i);need(at,utf8?2:2,stringEnd);
    const length=()=>{need(at,utf8?1:2,stringEnd);let n=utf8?b[at++]:u16(at);if(!utf8)at+=2;const mask=utf8?128:32768;if(n&mask){need(at,utf8?1:2,stringEnd);n=((n&(mask-1))*(utf8?256:65536))+(utf8?b[at++]:u16(at));if(!utf8)at+=2}return n};
    const chars=length(),bytes=utf8?length():chars*2;need(at,bytes+(utf8?1:2),stringEnd);
    if(utf8?b[at+bytes]!==0:u16(at+bytes)!==0)fail();
    strings.push(b.toString(utf8?'utf8':'utf16le',at,at+bytes));
   }
  }else if(type===0x102){
   if(!strings||header!==16)fail();need(p+16,20,end);
   const str=i=>{if(i===0xffffffff)return null;if(i>=strings.length)fail();return strings[i]};
   const name=str(u32(p+20)),offset=u16(p+24),width=u16(p+26),count=u16(p+28);
   if(offset<20||width<20||count>1024)fail();need(p+16+offset,width*count,end);
   const attrs=new Map();
   for(let i=0;i<count;i++){
    const a=p+16+offset+i*width,ns=str(u32(a)),key=str(u32(a+4)),kind=b[a+15],data=u32(a+16);
    if(u16(a+12)!==8)fail();
    const value=kind===3?str(data):kind>=0x10&&kind<=0x1f?data:null;
    const qualified=(ns===null?'':ns+':')+key;if(attrs.has(qualified))fail();attrs.set(qualified,value);
   }
   const android=key=>attrs.get('http://schemas.android.com/apk/res/android:'+key);
   if(depth===0){
    if(name!=='manifest'||result.packageName)fail();result.packageName=attrs.get('package');result.versionCode=android('versionCode');
    if(android('versionCodeMajor'))fail();result.versionName=android('versionName');
    if(attrs.has('split'))fail();
   }else if(depth===1&&name==='uses-sdk'){
    const sdk=android('minSdkVersion'),target=android('targetSdkVersion');
    if(!Number.isInteger(sdk)||sdk<1||(target!==undefined&&(!Number.isInteger(target)||target<1)))fail();
    result.minSdk=sdk;if(target!==undefined)result.targetSdk=target;
   }
   else if(depth===1&&['uses-permission','uses-permission-sdk-23','uses-permission-sdk-m'].includes(name)){
    const permission=android('name');if(typeof permission==='string')permissions.add(permission);
   }
   else if(depth===1&&name==='application'){const debug=android('debuggable');if(debug!==undefined&&debug!==0&&debug!==0xffffffff&&debug!==1)fail();result.debuggable=!!debug}
   if(depth===3&&name==='intent-filter'&&['activity','activity-alias'].includes(elements[depth-1]))filter={depth,view:false,browsable:false,data:[]};
   if(filter&&depth===filter.depth+1){
    if(name==='action'&&android('name')==='android.intent.action.VIEW')filter.view=true;
    if(name==='category'&&android('name')==='android.intent.category.BROWSABLE')filter.browsable=true;
    if(name==='data'){
     const data={};for(const key of ['scheme','host','port','path','pathPrefix','pathPattern','pathAdvancedPattern','mimeType']){const value=android(key);if(typeof value==='string')data[key]=value;}
     if(Object.keys(data).length)filter.data.push(data);
    }
   }
   elements.push(name);
   depth++;
  }else if(type===0x103){
   if(--depth<0)fail();elements.pop();
   if(filter&&depth===filter.depth){
    if(filter.view&&filter.browsable)for(const data of filter.data)links.set(JSON.stringify(data),data);
    filter=null;
   }
  }
  p=end;
 }
 if(depth!==0||typeof result.packageName!=='string'||!/^\w+(\.\w+)+$/.test(result.packageName)||!Number.isInteger(result.versionCode)||result.versionCode<1)fail();
 return {...result,targetSdk:result.targetSdk??result.minSdk,permissions:[...permissions].sort(),deepLinks:[...links.values()].sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),channel:result.debuggable?'debug':'release'};
}

// A missing inventory in an older catalogue is unknown, not an empty set.
export function compareManifests(before, after){
 const key=value=>typeof value==='string'?value:JSON.stringify(Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))));
 const difference=(old,next)=>{
  if(!Array.isArray(old)||!Array.isArray(next))return null;
  const a=new Map(old.map(v=>[key(v),v])),b=new Map(next.map(v=>[key(v),v]));
  return {added:[...b].filter(([k])=>!a.has(k)).map(([,v])=>v),removed:[...a].filter(([k])=>!b.has(k)).map(([,v])=>v)};
 };
 const fields={};
 for(const name of ['packageName','versionCode','versionName','minSdk','targetSdk','debuggable','channel']){
  if(before&&before[name]!==undefined&&after[name]!==undefined&&before[name]!==after[name])fields[name]={before:before[name],after:after[name]};
 }
 return {baselineAvailable:!!before,fields,permissions:difference(before?.permissions,after.permissions),deepLinks:difference(before?.deepLinks,after.deepLinks)};
}
