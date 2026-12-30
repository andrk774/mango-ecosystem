const {capacity,workspace}=require('./limits.cjs')
const {WebSocketServer} = require('ws')
const {OpenFeature,InMemoryProvider} = require('@openfeature/server-sdk')
const {BasicTracerProvider, SimpleSpanProcessor} = require('@opentelemetry/sdk-trace-base')
const Y = require('yjs')
const sync = require('y-protocols/sync')
const enc = require('lib0/encoding')
const dec = require('lib0/decoding')
const {createHash} = require('node:crypto')
const {readFileSync,openSync,readSync,closeSync} = require('node:fs')
let fonts
function loadFont(key){
  const fd=openSync(join(__dirname,'../public/live/fonts.bin'),'r')
  function read(offset,length){
    const data=Buffer.alloc(length)
    if(readSync(fd,data,0,length,offset)!==length)throw Error('Short read')
    return data
  }
  try{
    fonts??=JSON.parse(read(0,65536))
    return read(...fonts[key])
  }finally{closeSync(fd)}
}
const {join} = require('node:path')

// No user content, session identifiers, URLs or identity attributes enter traces.
const spans = []
const exporter = {
  export(batch, done) {
    for(const item of batch){
      spans.push({name:item.name,ms:Math.round(item.duration[0]*1000+item.duration[1]/1e6),ok:item.status.code!==2})
      if(spans.length>128)spans.shift()
    }
    done({code:0})
  },
  async shutdown(){}
}
const tracer = new BasicTracerProvider({spanProcessors:[new SimpleSpanProcessor(exporter)]}).getTracer('mango-work')
const domain='mango-work'
const ready=OpenFeature.setProviderAndWait(domain,new InMemoryProvider({
  collaboration:{disabled:false,variants:{enabled:true,off:false},defaultVariant:'enabled',
    contextEvaluator:context => context.bucket<context.percent?'enabled':'off'}
}))
const flags=OpenFeature.getClient(domain)
async function enabled(key,percent){
  await ready
  if(!Number.isInteger(percent)||percent<0||percent>100)return false
  const bucket=createHash('sha256').update(String(key)).digest().readUInt32BE()%100
  return flags.getBooleanValue('collaboration',false,{targetingKey:String(bucket),bucket,percent})
}
const maxBytes=512*1024
function frame(write){
  const e=enc.createEncoder()
  enc.writeVarUint(e,0)
  write(e)
  return enc.toUint8Array(e)
}
function install({server,origin,session,team,percent}){
  const rooms=new Map(),slots=capacity()
  let queuedBytes=0
  const wss=new WebSocketServer({noServer:true,maxPayload:maxBytes+32,perMessageDeflate:false})
  async function access(req,space){
    const user=await session(req)
    if(!user?.sub||!await enabled(space,await percent()))throw Error('Unavailable')
    return team.live(user,space)
  }
  function attach(socket,req,space,auth){
    let room=rooms.get(space)
    if(!room){
      const doc=new Y.Doc()
      const bytes=auth.read()
      if(bytes)Y.applyUpdate(doc,bytes)
      room={doc,peers:new Set()}
      rooms.set(space,room)
    }
    room.peers.add(socket)
    let pending=0,inFlight=0,chain=Promise.resolve(),credit=100,start=Date.now()
    const validate=async()=>{
      if((await access(req,space)).id!==auth.id)throw Error('Session expired')
    }
    const check=setInterval(()=>validate().catch(()=>socket.close(1008)),15000)
    check.unref()
    socket.on('close',()=>{
      clearInterval(check)
      room.peers.delete(socket)
      if(!room.peers.size){rooms.delete(space);room.doc.destroy()}
    })
    socket.on('error',()=>socket.terminate())
    socket.on('message',(bytes,binary)=>{
      if(Date.now()-start>1000){credit=100;start=Date.now()}
      if(socket.readyState!==1)return
      const count=bytes.length
      if(!binary||--credit<0||pending>=24||inFlight+count>3*maxBytes||queuedBytes+count>16*maxBytes)
        return socket.close(1008)
      pending++
      inFlight+=count
      queuedBytes+=count
      chain=chain.then(async()=>{
        if(socket.readyState!==1)return
        await validate()
        if(socket.readyState!==1)return
        const reader=dec.createDecoder(bytes)
        const type=dec.readVarUint(reader)
        if(type===1)return // No identity/presence broadcasting
        if(type!==0)throw Error('Protocol')
        const kind=dec.readVarUint(reader)
        if(kind===0){
          if(socket.bufferedAmount>2*maxBytes)return socket.close(1008)
          socket.send(frame(e=>sync.readSyncStep1(reader,e,room.doc)))
          return
        }
        if(kind!==1&&kind!==2)throw Error('Protocol')
        const update=dec.readVarUint8Array(reader)
        const span=tracer.startSpan('collaboration.sync')
        // Check the resulting snapshot before replacing the durable document.
        const copy=new Y.Doc()
        try{
          Y.applyUpdate(copy,Y.encodeStateAsUpdate(room.doc))
          Y.applyUpdate(copy,update)
          const next=Y.encodeStateAsUpdate(copy)
          if(next.length>maxBytes||copy.store.pendingStructs||copy.store.pendingDs)throw Error('Limit')
          if(!Buffer.from(next).equals(Buffer.from(Y.encodeStateAsUpdate(room.doc)))){
            auth.write(next)
            Y.applyUpdate(room.doc,update)
            const message=frame(e=>sync.writeUpdate(e,update))
            for(const other of room.peers){
              if(other===socket||other.readyState!==1)continue
              if(other.bufferedAmount>2*maxBytes)other.close(1008)
              else if(team.allowed(other.member,space))other.send(message)
              else other.close(1008)
            }
          }
        }catch(err){span.setStatus({code:2});throw err}
        finally{copy.destroy();span.end()}
      }).catch(()=>socket.close(1008)).finally(()=>{pending--;inFlight-=count;queuedBytes-=count})
    })
    socket.member=auth.id
    socket.send(frame(e=>sync.writeSyncStep1(e,room.doc)))
  }
  server.on('upgrade',async(req,socket,head)=>{
    socket.on('error',()=>socket.destroy())
    const match=/^\/work\/live\/([1-9]\d{0,12})$/.exec(req.url)
    if(!match||req.headers.origin!==origin||req.method!=='GET')return socket.destroy()
    const lease=slots.begin()
    if(!lease)return socket.destroy()
    socket.once('close',lease.release)
    const deadline=setTimeout(()=>socket.destroy(),10000)
    deadline.unref()
    socket.once('close',()=>clearTimeout(deadline))
    const space=Number(match[1])
    try{
      const auth=await access(req,space)
      if(socket.destroyed||!lease.confirm(auth.id,space))return socket.destroy()
      wss.handleUpgrade(req,socket,head,ws=>{
        clearTimeout(deadline)
        try{attach(ws,req,space,auth)}catch{ws.close(1011)}
      })
    }catch{socket.destroy()}
  })
  return async function route(req,res,url,user){
    if(!url.pathname.startsWith('/work/live'))return false
    function send(status,data,type='text/plain; charset=utf-8'){
      res.writeHead(status,{'Content-Type':type,'Cache-Control':'private, no-store'})
      res.end(data)
      return true
    }
    if(req.method!=='GET'||!user?.sub)return send(403,'Войдите в Mango ID')
    const path=url.pathname
    if(path==='/work/live/stats'&&user.isOps)return send(200,JSON.stringify(spans),'application/json')
    if(path==='/work/live/app.js'||path==='/work/live/app.css'){
      return send(200,readFileSync(join(__dirname,'../public/live',path.slice(11))),path.endsWith('.js')?'text/javascript':'text/css')
    }
    if(/^\/work\/live\/fonts\/[a-zA-Z]+\/[a-zA-Z0-9_-]+\.woff2$/.test(path)){
      try{return send(200,loadFont(path.slice(11)),'font/woff2')}catch{return send(404,'')}
    }
    const space=workspace(url)
    if(path!=='/work/live'||!Number.isSafeInteger(space)||space<=0)return send(404,'Нет такой доски')
    try{
      const auth=await access(req,space)
      const nonce=createHash('sha256').update(auth.id+':'+space).digest('hex')
      res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self' "+origin.replace(/^http/,'ws')+"; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
      return send(200,readFileSync(join(__dirname,'../public/live/index.html'),'utf8').replace('%%KEY%%',nonce).replace('%%SPACE%%',String(space)),'text/html; charset=utf-8')
    }catch{return send(403,'Совместная доска недоступна. Проверьте доступ к календарю.')}
  }
}
module.exports={install,enabled,spans}
