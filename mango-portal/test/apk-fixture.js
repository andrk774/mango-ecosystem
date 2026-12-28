export function apkFixture({packageName='com.example.demo',versionCode=1,versionName='1.0',debug=true,targetSdk,permissions=[],deepLinks=[]}={}){
 const strings=['manifest','package',packageName,'http://schemas.android.com/apk/res/android','versionCode','versionName',versionName,'uses-sdk','minSdkVersion','application','debuggable','targetSdkVersion','uses-permission','name','activity','intent-filter','action','category','data','android.intent.action.VIEW','android.intent.category.BROWSABLE',...permissions,...deepLinks.flatMap(link=>Object.entries(link).flat())];
 const encoded=strings.map(s=>{const b=Buffer.from(s);return Buffer.concat([Buffer.from([s.length,b.length]),b,Buffer.alloc(1)])});
 const pool=Buffer.alloc(28+4*strings.length+encoded.reduce((n,b)=>n+b.length,0));pool.writeUInt16LE(1);pool.writeUInt16LE(28,2);pool.writeUInt32LE(pool.length,4);pool.writeUInt32LE(strings.length,8);pool.writeUInt32LE(256,16);pool.writeUInt32LE(28+4*strings.length,20);
 let at=28+4*strings.length;for(let i=0;i<strings.length;i++){pool.writeUInt32LE(at-28-4*strings.length,28+4*i);encoded[i].copy(pool,at);at+=encoded[i].length}
 const tag=(name,attrs)=>{const b=Buffer.alloc(36+20*attrs.length);b.writeUInt16LE(0x102);b.writeUInt16LE(16,2);b.writeUInt32LE(b.length,4);b.writeUInt32LE(0xffffffff,12);b.writeUInt32LE(0xffffffff,16);b.writeUInt32LE(name,20);b.writeUInt16LE(20,24);b.writeUInt16LE(20,26);b.writeUInt16LE(attrs.length,28);attrs.forEach(([ns,key,type,value],i)=>{const a=36+20*i;b.writeUInt32LE(ns,a);b.writeUInt32LE(key,a+4);b.writeUInt32LE(0xffffffff,a+8);b.writeUInt16LE(8,a+12);b[a+15]=type;b.writeUInt32LE(value,a+16)});return b};
 const end=()=>{const b=Buffer.alloc(24);b.writeUInt16LE(0x103);b.writeUInt16LE(16,2);b.writeUInt32LE(24,4);return b};
 const sdk=[[3,8,16,26]];if(targetSdk!==undefined)sdk.push([3,strings.indexOf('targetSdkVersion'),16,targetSdk]);
 const extraPermissions=permissions.flatMap(value=>[tag(strings.indexOf('uses-permission'),[[3,strings.indexOf('name'),3,strings.indexOf(value)]]),end()]);
 const linkTags=deepLinks.length?[tag(strings.indexOf('activity'),[]),tag(strings.indexOf('intent-filter'),[]),tag(strings.indexOf('action'),[[3,strings.indexOf('name'),3,strings.indexOf('android.intent.action.VIEW')]]),end(),tag(strings.indexOf('category'),[[3,strings.indexOf('name'),3,strings.indexOf('android.intent.category.BROWSABLE')]]),end(),...deepLinks.flatMap(link=>[tag(strings.indexOf('data'),Object.entries(link).map(([key,value])=>[3,strings.indexOf(key),3,strings.indexOf(value)])),end()]),end(),end()]:[];
 const body=Buffer.concat([pool,tag(0,[[0xffffffff,1,3,2],[3,4,16,versionCode],[3,5,3,6]]),tag(7,sdk),end(),...extraPermissions,tag(9,[[3,10,18,debug?1:0]]),...linkTags,end(),end()]);
 const xml=Buffer.alloc(8);xml.writeUInt16LE(3);xml.writeUInt16LE(8,2);xml.writeUInt32LE(body.length+8,4);
 const data=Buffer.concat([xml,body]),name=Buffer.from('AndroidManifest.xml'),local=Buffer.alloc(30),central=Buffer.alloc(46),eocd=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
 central.writeUInt32LE(0x02014b50);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);
 eocd.writeUInt32LE(0x06054b50);eocd.writeUInt16LE(1,8);eocd.writeUInt16LE(1,10);eocd.writeUInt32LE(central.length+name.length,12);eocd.writeUInt32LE(local.length+name.length+data.length,16);
 return Buffer.concat([local,name,data,central,name,eocd]);
}
