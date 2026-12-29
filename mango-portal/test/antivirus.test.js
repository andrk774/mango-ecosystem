import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {scanFile} from '../src/antivirus.js';

test('INSTREAM sends complete bytes and requires an explicit clean response',async()=>{
 const root=await mkdtemp(join(tmpdir(),'mango-av-'));
 const file=join(root,'sample');const content=Buffer.alloc(140000,65);await writeFile(file,content);
 let answer='stream: OK',received=Buffer.alloc(0),early=false;
 const server=net.createServer(socket=>{
  socket.on('error',()=>{});let data=Buffer.alloc(0),command=false;received=Buffer.alloc(0);
  socket.on('data',chunk=>{
   data=Buffer.concat([data,chunk]);
   if(!command){if(data.length<10)return;assert.equal(data.subarray(0,10).toString(),'zINSTREAM\0');data=data.subarray(10);command=true;if(early){socket.end('stream: OK\0');return;}}
   while(data.length>=4){const size=data.readUInt32BE();if(data.length<4+size)return;
    if(!size){socket.end(answer+'\0');return;}
    received=Buffer.concat([received,data.subarray(4,4+size)]);data=data.subarray(4+size);
   }
  });
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const options={env:{MANGO_ANTIVIRUS_HOST:'127.0.0.1',MANGO_ANTIVIRUS_PORT:String(server.address().port)},timeout:1000};
 try{
  await scanFile(file,options);assert.deepEqual(received,content);
  await assert.rejects(scanFile(file,{...options,expectedSha256:'0'.repeat(64)}),{status:503});
  answer='stream: OK\0stream: Test.Signature FOUND';await assert.rejects(scanFile(file,options),{status:503});
  answer='stream: Test.Signature FOUND';await assert.rejects(scanFile(file,options),{status:422});
  for(const limit of ['MaxScanTime','MaxScanSize']){answer='stream: Heuristics.Limits.Exceeded.'+limit+' FOUND';await assert.rejects(scanFile(file,options),{status:503});}
  answer='stream: size limit exceeded ERROR';await assert.rejects(scanFile(file,options),{status:503});
  early=true;await assert.rejects(scanFile(file,options),{status:503});early=false;
  await assert.rejects(scanFile(file,{...options,maxBytes:20}),{status:413});
  await assert.rejects(scanFile(file,{env:{MANGO_ANTIVIRUS_MODE:'disabled',MANGO_ENV:'PRODUCTION'}}),{status:503});
  await scanFile(file,{env:{MANGO_ANTIVIRUS_MODE:'disabled',MANGO_ENV:'TEST'}});
 }finally{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});}
 await assert.rejects(scanFile(file,options),{status:503});
});

test('scanner deadline fails closed without an acknowledgement',async()=>{
 const root=await mkdtemp(join(tmpdir(),'mango-av-timeout-')),file=join(root,'sample');await writeFile(file,'hello');
 const clients=new Set();const server=net.createServer(s=>{clients.add(s);s.on('data',()=>{});s.on('error',()=>{});s.on('close',()=>clients.delete(s));});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{await assert.rejects(scanFile(file,{env:{MANGO_ANTIVIRUS_HOST:'127.0.0.1',MANGO_ANTIVIRUS_PORT:String(server.address().port)},timeout:80}),{status:503});}
 finally{for(const s of clients)s.destroy();await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true});}
});
