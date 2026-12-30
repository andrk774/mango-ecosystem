import test from 'node:test'
import assert from 'node:assert/strict'
import {assist} from '../src/team.js'
import {openTeam} from '../src/team-store.js'
import {redact} from '../src/pii.js'
test('shared documents recheck active membership before every write',t=>{
 const db=openTeam(':memory:')
 t.after(()=>db.close())
 const a=db.account({sub:'a'}),b=db.account({sub:'b'}),space=db.state(a).space
 db.mutate(a,{space,action:'invite',to:b.address})
 assert.throws(()=>db.live(b.id,space))
 db.mutate(b,{space,action:'accept'})
 const live=db.live(b.id,space)
 live.write(Buffer.from('sample'))
 assert.equal(Buffer.from(db.live(a.id,space).read()).toString(),'sample')
 db.mutate(a,{space,action:'remove',to:b.address})
 assert.throws(()=>live.read())
 assert.throws(()=>live.write(Buffer.from('changed')))
})
test('AI gateway masks both user fields before dispatch',async()=>{
 const req={body:'Почта test@example.org, СНИЛС 000-000-000 00',question:'+7 (000) 555-00-00',source:'Mail',mode:'gateway',confirm:true}
 await assist({id:'fake'},req,{aiKey:'fixture',model:'test',aiURL:'https://example.org/'},async(u,o)=>{
   const data=JSON.parse(JSON.parse(o.body).messages.at(-1).content)
   assert.equal(data.document,'Почта [EMAIL], СНИЛС [SNILS]')
   assert.equal(data.question,'[PHONE]')
   return {ok:true,json:async()=>({choices:[{message:{content:'ok'}}]})}
 })
 assert.equal(redact('Заказ 45, пароль: test123'),'Заказ 45, [TOKEN]')
})
