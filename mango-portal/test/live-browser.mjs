import http from 'node:http'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {openTeam} from '../src/team-store.js'
import hub from '../src/live-hub.cjs'
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'@playwright/test')
const db=openTeam(':memory:')
const a=db.account({sub:'test-1'}),b=db.account({sub:'test-2'}),space=db.state(a).space
db.mutate(a,{space,action:'invite',to:b.address})
db.mutate(b,{space,action:'accept'})
const team={
 live:(u,s)=>db.live(u.id,s),
 allowed(id,s){try{db.membership(id,s);return true}catch{return false}}
}
const session=req=>req.headers.cookie==='user=2'?{sub:'test-2',id:b.id}:{sub:'test-1',id:a.id}
let route,percent=100
const server=http.createServer(async(req,res)=>{
 if(!await route(req,res,new URL(req.url,origin),session(req))){res.writeHead(404);res.end()}
})
await new Promise(r=>server.listen(0,'127.0.0.1',r))
const origin='http://127.0.0.1:'+server.address().port
route=hub.install({server,origin,session,team,percent:()=>percent})
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
try{
 const url=origin+'/work/live?space='+space
 const left=await browser.newPage(),right=await browser.newPage({viewport:{width:390,height:820}})
 await right.context().addCookies([{name:'user',value:'2',url:origin}])
 for(const tab of [left,right]){
  tab.on('pageerror',err=>console.error('Page error',err.message))
  tab.on('console',msg=>{if(msg.type()==='error')console.error(msg.text().slice(0,220))})
  await tab.goto(url,{waitUntil:'domcontentloaded'})
  await tab.waitForSelector('#drawing canvas')
  await tab.waitForSelector('#note:enabled')
 }
 console.log('PASS board on desktop and mobile')
 await left.bringToFront()
 const rectangle=left.locator('label').filter({hasText:/^2$/}).first()
 await rectangle.click()
 const surface=left.locator('#drawing canvas.interactive').first()
 const box=await surface.boundingBox()
 await left.mouse.move(box.x+420,box.y+220)
 await left.mouse.down()
 await left.mouse.move(box.x+630,box.y+370,{steps:8})
 await left.mouse.up()
 await left.waitForFunction(()=>!!document.querySelector('.excalidraw'))
 if(process.env.BOARD_SHOT)await left.screenshot({path:process.env.BOARD_SHOT})
 for(let t=0;t<50&&!(db.live(a.id,space).read()?.length>100);t++)await left.waitForTimeout(150)
 assert(db.live(a.id,space).read()?.length>100,'drawing snapshot')
 console.log('PASS drawing snapshot')
 await left.fill('#note','Команда')
 await right.waitForFunction(()=>document.querySelector('#note').value==='Команда')
 await right.check('#save')
 await right.waitForSelector('#save:enabled')
 await right.context().setOffline(true)
 await right.fill('#note','Команда 🎨')
 await right.context().setOffline(false)
 await left.waitForFunction(()=>document.querySelector('#note').value==='Команда 🎨')
 console.log('PASS two sessions, offline merge')
 await left.reload()
 await left.waitForFunction(()=>document.querySelector('#note').value==='Команда 🎨')
 await right.uncheck('#save')
 db.mutate(a,{space,action:'remove',to:b.address})
 await left.fill('#note','Закрыто')
 await right.waitForFunction(()=>document.querySelector('output').textContent.includes('закрыт'))
 assert.notEqual(await right.inputValue('#note'),'Закрыто')
 assert.equal((await right.goto(url)).status(),403)
 percent=0
 assert.equal((await left.goto(url)).status(),403)
 assert(hub.spans.some(x=>x.ok))
 console.log('PASS reload, revoke access, emergency disable, tracing')
}finally{
 await browser.close()
 server.closeAllConnections()
 server.close()
 db.close()
}
