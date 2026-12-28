import {createHmac} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {isAbsolute} from 'node:path';
import {request} from 'node:http';

// The existing Mango Anti-Fraud contract is scoped by the application key.
// This optional connector can only use an operator-mounted local Unix socket.
export async function antiFraudSignal({sub,id},env=process.env) {
  const socketPath=env.MANGO_VISION_SOCKET;
  if (!socketPath || !env.MANGO_VISION_KEY_FILE || env.MANGO_ID_EVENTS==='poll') return;
  if (!isAbsolute(socketPath)||!isAbsolute(env.MANGO_VISION_KEY_FILE)) throw Error('invalid local path');
  const token=(await readFile(env.MANGO_VISION_KEY_FILE,'utf8')).trim();
  if (!/^[\w-]{32,128}$/.test(token)) throw Error('invalid application key');
  const tag=(domain,input)=>createHmac('sha256',token).update(domain+'\0'+input).digest('hex');
  const body=JSON.stringify({kind:'login_ok',event_id:tag('event',id),actor:tag('subject',sub),kopecks:0});
  return new Promise((resolve,reject)=>{
    const req=request({socketPath,method:'POST',path:'/v1/events',agent:false,
      signal:AbortSignal.timeout(1500),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}},
    async res=>{
      try {
        if (res.statusCode!==200) {res.destroy();throw Error('signal unavailable');}
        const parts=[];
        let size=0;
        for await (const chunk of res) {
          size+=chunk.length;
          if (size>16384) throw Error('oversize response');
          parts.push(chunk);
        }
        const {score,reasons}=JSON.parse(Buffer.concat(parts).toString());
        resolve({score,reasons});
      } catch (err) { reject(err); }
    });
    req.once('error',reject);
    req.end(body);
  });
}
