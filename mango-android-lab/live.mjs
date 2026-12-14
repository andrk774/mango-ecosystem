import {spawn} from 'node:child_process';

const limit=512*1024;
const start=Buffer.from([0xff,0xd8]), end=Buffer.from([0xff,0xd9]);
export function jpegParser(emit){
  let data=Buffer.alloc(0);
  return chunk=>{
    data=Buffer.concat([data,chunk]);
    for(;;){
      const from=data.indexOf(start);
      if(from<0){data=data.subarray(-1);return;}
      data=data.subarray(from);
      const last=data.indexOf(end,2);
      if(last<0){if(data.length>limit)data=Buffer.alloc(0);return;}
      if(last+2<=limit)emit(data.subarray(0,last+2));
      data=data.subarray(last+2);
    }
  };
}

export const jpegArgs=['-nostdin','-loglevel','error','-probesize','32','-analyzeduration','0',
  '-f','h264','-i','pipe:0','-an','-vf','fps=4,scale=540:-2','-q:v','6','-c:v','mjpeg','-f','image2pipe','pipe:1'];

// No video files, listening sockets or independent control channel. The portal
// must keep granting a short viewing lease for the stream to stay open.
export function createStream({adb,ffmpeg,send,onSize,launch=spawn}){
  let current=null, timer;
  function stop(){
    clearTimeout(timer);
    const pair=current;
    current=null;
    if(pair){pair.source.kill();pair.encoder.kill();}
  }
  function sync(lease){
    if(!lease||!/^[a-zA-Z0-9._:-]{1,100}$/.test(lease.serial)||!/^[a-f0-9-]{36}$/.test(lease.id))return stop();
    if(current?.id!==lease.id){
      stop();
      const options={windowsHide:true,stdio:['ignore','pipe','ignore']};
      const source=launch(adb,['-s',lease.serial,'exec-out','screenrecord','--output-format=h264',
        '--time-limit','30','--bit-rate','2500000','-'],options);
      const encoder=launch(ffmpeg,jpegArgs,{...options,stdio:['pipe','pipe','ignore']});
      const pair=current={id:lease.id,source,encoder};
      const finish=()=>{if(current===pair)stop();};
      for(const child of [source,encoder]){
        child.once('error',finish);child.once('exit',finish);
        child.stdout.on('error',finish);
      }
      encoder.stdin.on('error',finish);
      source.stdout.pipe(encoder.stdin);
      let sending=false;
      encoder.stdout.on('data',jpegParser(bytes=>{
        if(sending||current!==pair)return; // drop frames instead of building a backlog
        sending=true;
        send(lease.id,bytes).catch(finish).finally(()=>{sending=false;});
      }));
      onSize(lease.serial).catch(finish);
    }
    clearTimeout(timer);
    timer=setTimeout(stop,6500);
    timer.unref();
  }
  return {sync,stop};
}
