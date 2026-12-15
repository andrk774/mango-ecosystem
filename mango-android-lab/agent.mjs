import {createStream} from './live.mjs';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const exec=promisify(execFile);
export function parseDevices(text){return text.split(/\r?\n/).slice(1).flatMap(line=>{const m=line.match(/^([A-Za-z0-9._:-]+)\s+(device|offline|unauthorized)\b(.*)$/);if(!m)return [];return [{serial:m[1],state:m[2],model:(m[3].match(/model:(\S+)/)?.[1]||m[1]).replaceAll('_',' ')}];});}
export function inputArgs(job,width,height){
  const coord=(v,scale)=>{if(!Number.isFinite(v)||v<0||v>1)throw Error('Invalid coordinate');return String(Math.min(scale-1,Math.round(v*scale)));};
  if(job.action==='key'){if(![3,4,187].includes(job.key))throw Error('Invalid key');return ['shell','input','keyevent',String(job.key)];}
  if(job.action==='tap')return ['shell','input','tap',coord(job.x,width),coord(job.y,height)];
  if(job.action==='swipe')return ['shell','input','swipe',coord(job.x,width),coord(job.y,height),coord(job.x2,width),coord(job.y2,height),'350'];
  throw Error('Invalid input');
}
export async function logsCommand(pkg,lookup){
  const base=['logcat','-d','-t','250','-v','threadtime'];
  if(pkg===undefined||pkg==='')return base;
  if(typeof pkg!=='string'||pkg.length>200||!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(pkg))
    throw Error('Некорректное имя пакета');
  const out=await lookup(['shell','pidof','-s',pkg]).catch(()=>null);
  const pid=out?.stdout?.trim();
  if(!/^[1-9]\d{0,8}$/.test(pid||''))throw Error('Запустите приложение на телефоне и повторите запрос');
  return [...base,'--pid='+pid];
}
// Verify a visible activity and a stable main process. No forced stop, data reset or screenshots.
export async function verifyLaunch(pkg,runAdb,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  if(typeof pkg!=='string'||pkg.length>200||!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(pkg))
    throw Error('Некорректный пакет');
  async function read(args){
    try{return String((await runAdb(['shell',...args])).stdout).trim();}
    catch{return '';}
  }
  const start=await read(['am','start','-W','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-p',pkg]);
  if(!/^Status:\s*ok\s*$/im.test(start)||/^Error/im.test(start))throw Error('Android не подтвердил запуск. Проверьте установку приложения и разблокируйте экран.');
  const elapsed=start.match(/^TotalTime:\s*(\d+)/m)?.[1];
  let firstPid;
  for(const delay of [1200,3000]){
    await wait(delay);
    const pid=await read(['pidof','-s',pkg]);
    if(!/^[1-9]\d{0,8}$/.test(pid))throw Error('Не найден основной процесс приложения');
    if(firstPid&&firstPid!==pid)throw Error('Процесс перезапустился во время проверки');
    firstPid=pid;
    const activities=await read(['dumpsys','activity','activities']);
    const visible=activities.split(/\r?\n/).some(line=>
      /(?:topResumedActivity|mResumedActivity|ResumedActivity)\s*[:=]/.test(line)&&line.includes(' '+pkg+'/'));
    if(!visible)throw Error('Приложение не подтверждено на переднем плане. Проверьте экран и системные диалоги.');
  }
  const rows=[pkg+' · приложение на переднем плане, процесс стабилен в двух замерах'];
  if(elapsed)rows.push('Время запуска по Android · '+elapsed+' мс');
  const battery=await read(['dumpsys','battery']);
  const level=battery.match(/^\s*level:\s*(\d+)/m)?.[1],scale=battery.match(/^\s*scale:\s*(\d+)/m)?.[1];
  const temp=battery.match(/^\s*temperature:\s*(-?\d+)/m)?.[1];
  if(level&&Number(scale)>0)rows.push('Заряд · '+Math.round(100*Number(level)/Number(scale))+'%');
  if(temp)rows.push('Температура аккумулятора · '+Number(temp)/10+' °C');
  const memory=(await read(['cat','/proc/meminfo'])).match(/^MemAvailable:\s*(\d+) kB/m)?.[1];
  if(memory)rows.push('Доступно ОЗУ · '+Math.floor(Number(memory)/1024)+' МиБ');
  return {ok:true,text:rows.join('\n')};
}
export async function run(config,{once=false}={}){
  const endpoint=new URL(config.url);if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.port||endpoint.pathname!=='/'||endpoint.search||endpoint.hash)throw Error('Canonical HTTPS portal URL required');
  if(typeof config.token!=='string'||config.token.length<32)throw Error('Agent token required');
  const adb=config.adb||'adb',dimensions=new Map();let stopped=false;
  process.once('SIGINT',()=>{stopped=true;});process.once('SIGTERM',()=>{stopped=true;});
  const call=(args,options={})=>exec(adb,args,{windowsHide:true,timeout:15000,maxBuffer:12*1024*1024,...options});
  async function request(path,body,raw=false){const r=await fetch(new URL('/lab/agent'+path,endpoint),{method:body?'POST':'GET',redirect:'error',headers:{Authorization:'Bearer '+config.token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(raw?120000:25000)});if(!r.ok)throw Error('Lab HTTP '+r.status);return raw?r:r.json();}
  const video=createStream({adb,ffmpeg:config.ffmpeg||'ffmpeg',
    send:async(id,bytes)=>{
      const r=await fetch(new URL('/lab/agent/frame/'+id,endpoint),{
        method:'POST',redirect:'error',headers:{Authorization:'Bearer '+config.token,'Content-Type':'image/jpeg'},
        body:bytes,signal:AbortSignal.timeout(2000)});
      await r.body?.cancel();
      if(!r.ok)throw Error('Поток остановлен');
    },
    onSize:async serial=>{
      const {stdout}=await call(['-s',serial,'exec-out','screencap','-p'],{encoding:'buffer'});
      if(stdout.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid screenshot');
      dimensions.set(serial,[stdout.readUInt32BE(16),stdout.readUInt32BE(20)]);
    }
  });
  async function execute(job){
    if(!/^[a-f0-9-]{36}$/.test(job.id)||! /^[A-Za-z0-9._:-]{1,100}$/.test(job.serial)||Date.now()-job.created>60000)throw Error('Invalid or expired job');
    const args=['-s',job.serial];
    if(job.action==='verifyLaunch')return verifyLaunch(job.package,cmd=>call([...args,...cmd]));
    if(job.action==='screen'){
      const {stdout}=await call([...args,'exec-out','screencap','-p'],{encoding:'buffer'});
      if(stdout.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Invalid screenshot');dimensions.set(job.serial,[stdout.readUInt32BE(16),stdout.readUInt32BE(20)]);
      return {ok:true,png:stdout.toString('base64'),text:'Снимок экрана получен'};
    }
    let command;
    if(['tap','swipe','key'].includes(job.action)){
      if(job.action!=='key'&&!dimensions.has(job.serial))throw Error('Сначала обновите экран');
      // Refresh dimensions before touch, so rotation does not target coordinates from an old orientation.
      if(job.action!=='key'){const {stdout}=await call([...args,'exec-out','screencap','-p'],{encoding:'buffer'});const current=[stdout.readUInt32BE(16),stdout.readUInt32BE(20)];if(current.join()!==dimensions.get(job.serial).join()){dimensions.set(job.serial,current);throw Error('Ориентация изменилась. Обновите экран');}}
      command=inputArgs(job,...(dimensions.get(job.serial)||[1,1]));
    }else if(job.action==='logs')command=await logsCommand(job.package,cmd=>call([...args,...cmd]));
    else if(job.action==='apps')command=['shell','pm','list','packages','-3'];
    else if(job.action==='info'){
      const pieces=[];for(const [label,cmd] of [['Model',['shell','getprop','ro.product.model']],['Android',['shell','getprop','ro.build.version.release']],['SDK',['shell','getprop','ro.build.version.sdk']],['Screen',['shell','wm','size']],['Battery',['shell','dumpsys','battery']]]){const {stdout}=await call([...args,...cmd]);pieces.push(label+':\n'+stdout.trim());}return {ok:true,text:pieces.join('\n\n')};
    }else if(job.action==='launch'){
      if(!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(job.package||'')||job.package.length>200)throw Error('Invalid package');command=['shell','monkey','-p',job.package,'-c','android.intent.category.LAUNCHER','1'];
    }else if(job.action==='install'){
      const folder=await mkdtemp(join(tmpdir(),'mango-lab-'));
      try{
        const response=await request('/apk/'+job.id,null,true);const chunks=[];let size=0;
        for await(const part of response.body){size+=part.length;if(size>150*1024*1024)throw Error('APK too large');chunks.push(part);}
        const bytes=Buffer.concat(chunks);if(createHash('sha256').update(bytes).digest('hex')!==response.headers.get('x-apk-sha256'))throw Error('APK checksum mismatch');
        const file=join(folder,'app.apk');await writeFile(file,bytes);const {stdout,stderr}=await call([...args,'install','-r',file],{timeout:120000});if(!/\bSuccess\b/.test(stdout))throw Error((stdout+stderr).slice(0,2000));return {ok:true,text:stdout};
      }finally{await rm(folder,{recursive:true,force:true});}
    }else throw Error('Unsupported command');
    const {stdout,stderr}=await call([...args,...command]);return {ok:true,text:(stdout+stderr).slice(-64000)||'Выполнено'};
  }
  console.log(new Date().toISOString(),'Mango Lab agent started');
  do{
    try{
      const {stdout}=await call(['devices','-l']);const devices=parseDevices(stdout);
      const report={devices,version:'2',verifyLaunch:true,live:config.live===true};
      const {job,stream}=await request('/poll',report);
      video.sync(report.live&&stream&&devices.some(d=>d.serial===stream.serial&&d.state==='device')?stream:null);
      if(job){const heartbeat=setInterval(()=>request('/heartbeat',report).catch(()=>{}),5000);let result;try{result=await execute(job);}catch(e){result={ok:false,error:String(e.stderr||e.message).slice(0,2000)};}finally{clearInterval(heartbeat);}
        await request('/result/'+job.id,result);console.log(new Date().toISOString(),job.action,result.ok?'ok':'error');
      }
    }catch(e){video.stop();console.error(new Date().toISOString(),String(e.message).replaceAll(config.token,'[redacted]'));}
    if(!once&&!stopped)await new Promise(r=>setTimeout(r,1500));
  }while(!once&&!stopped);
  video.stop();
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const config=JSON.parse(await readFile(process.argv[2]||new URL('./config.json',import.meta.url),'utf8'));
  await run(config,{once:process.argv.includes('--once')});
}
