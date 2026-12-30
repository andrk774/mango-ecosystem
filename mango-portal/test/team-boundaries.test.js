import test from 'node:test'
import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {createTeam} from '../src/team.js'
import {openTeam} from '../src/team-store.js'
import {escape} from '../src/security.js'

const text = 'Лето <2027> & "O’Neil" / O\'Brien'
test('a board caption is text and round-trips as a parameter in SQLite', t=>{
 const db=openTeam(':memory:')
 t.after(()=>db.close())
 const owner=db.account({sub:'fixture'})
 const space=db.state(owner).space
 db.mutate(owner,{action:'card',body:text,space,x:0,y:0,color:'mint'})
 const [card]=db.state(owner,space).cards
 assert.equal(card.body,text)
 assert.equal(escape(card.body),'Лето &lt;2027&gt; &amp; &quot;O’Neil&quot; / O&#39;Brien')
 assert.equal(db.state(owner).cards.length,1)
})

test('team changes require the matching origin and session token',async t=>{
 const origin='https://work.example.test'
 const route=createTeam(origin,{directory:':memory:'})
 t.after(()=>route.close())
 const user={sub:'fixture',csrf:'test-only-session'}
 const url=new URL('/work/do',origin)
 async function request(source,token){
   const req=Readable.from([Buffer.from(JSON.stringify({action:'assist',mode:'local',body:text,source:'Board',question:'Тема'}))])
   req.method='POST'
   req.headers={'content-type':'application/json',origin:source,'x-csrf-token':token}
   let status
   const res={writeHead(code){status=code},end(){}}
   assert.equal(await route(req,res,url,user),true)
   return status
 }
 assert.equal(await request(undefined,user.csrf),403)
 assert.equal(await request('https://other.example.test',user.csrf),403)
 assert.equal(await request(origin,undefined),403)
 assert.equal(await request(origin,'other-session'),403)
 assert.equal(await request(origin,user.csrf),200)
})
