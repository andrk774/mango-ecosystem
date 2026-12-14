import {loginPath} from '../src/login-path.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openTeam,domain} from '../src/team-store.js';
import {assist} from '../src/team.js';

const setup=(t,opts={})=>{
 const db=openTeam(':memory:',{rooms:['A'],aliases:{one:'alpha'},...opts});
 t.after(()=>db.close());
 const [a,b,c]=['one','two','three'].map(sub=>db.account({sub,name:sub}));
 return {db,a,b,c,space:db.state(a).space};
};
const status=code=>e=>e.status===code;
test('Mail · повтор при потере ответа, личные папки и отдельная доставка',t=>{
 const {db,a,b,c}=setup(t);
 assert.equal(a.address,'alpha@'+domain);
 const send={action:'send',stamp:randomUUID(),to:b.address,subject:'Заявка',body:'К 12:00'};
 const {id}=db.mutate(a,send);
 assert.equal(db.mutate(a,send).id,id);
 assert.throws(()=>db.mutate(a,{...send,body:'К 13:00'}),status(409));
 assert.throws(()=>db.mutate(a,{...send,stamp:randomUUID(),to:'test@example.org'}),status(503));
 assert.equal(db.state(b).inbox.length,1);
 assert.throws(()=>db.mutate(c,{action:'read',id}),status(404));
 assert.equal(db.mutate(b,{action:'read',id}).body,send.body);
 assert.equal(db.state(b).inbox[0].read,1);
 assert.throws(()=>db.mutate(b,{action:'delete',id,folder:'sent'}),status(403));
 db.mutate(b,{action:'delete',id,folder:'inbox'});
 assert.equal(db.state(b).inbox.length,0);
 assert.equal(db.state(a).sent.length,1);
 assert.equal(db.letter(a,id).body,send.body);
});
test('Mail · внешний транспорт получает задание один раз и подтверждает доставку',t=>{
 const {db,a}=setup(t,{outgoing:true});
 const external='sender@example.org';
 const data={stamp:randomUUID(),subject:'Тест',body:'Текст'};
 const incoming={...data,action:'incoming',from:external,to:a.address};
 db.relay(incoming);db.relay(incoming);
 assert.equal(db.state(a).inbox.length,1);
 assert.throws(()=>db.relay({...incoming,from:'other@'+domain}),status(403));
 db.mutate(a,{...data,action:'send',to:external});
 const {id,token}=db.relay({action:'next'});
 assert.ok(token);assert.deepEqual(db.relay({action:'next'}),{});
 assert.throws(()=>db.relay({action:'delivered',id,token:'stale'}),status(409));
 db.relay({action:'delivered',id,token});
 assert.equal(db.state(a).sent[0].delivery,'delivered');
});
test('Команда · согласие, одновременные правки и отзыв доступа',t=>{
 const {db,a,b,c,space}=setup(t);
 db.mutate(a,{action:'invite',space,to:b.address});
 assert.throws(()=>db.state(b,space),status(403));
 assert.equal(db.mutate(b,{action:'accept',space}).space,space);
 assert.throws(()=>db.mutate(b,{action:'invite',space,to:c.address}),status(403));
 db.mutate(a,{space,action:'card',x:23,y:125,color:'mint',body:'Идея'});
 const card=db.state(b,space).cards[0];
 assert.equal(card.canErase,0);
 assert.throws(()=>db.mutate(b,{...card,space,action:'erase'}),status(403));
 db.mutate(b,{...card,space,action:'card',x:250});
 assert.throws(()=>db.mutate(a,{...card,space,action:'card',body:'Идея 2'}),status(409));
 const newer=db.state(a,space).cards[0];assert.equal(newer.x,250);
 db.mutate(a,{action:'remove',space,to:b.address});
 assert.throws(()=>db.state(b,space),status(403));
 assert.throws(()=>db.mutate(b,{...newer,space,action:'card'}),status(403));
 db.mutate(a,{...newer,space,action:'erase'});
 assert.deepEqual(db.state(a,space).cards,[]);
});
test('Календарь · пересечение в разных командах, соседний интервал и отмена',t=>{
 const {db,a,b,space}=setup(t);
 const other=db.state(b).space;
 const start=Date.now()+86400000;
 const e={action:'event',space,title:'Встреча',room:'A',start,end:start+3600000};
 const {id}=db.mutate(a,e);
 assert.throws(()=>db.mutate(b,{...e,space:other}),status(409));
 db.mutate(b,{...e,space:other,start:e.end,end:e.end+60000});
 assert.equal(db.state(b).events.length,1);
 assert.throws(()=>db.mutate(b,{action:'cancel',space:other,id}),status(403));
 db.mutate(a,{action:'cancel',space,id});
 db.mutate(b,{...e,space:other});
 assert.equal(db.state(b).events.length,2);
});
test('Помощник · локальная выдержка не обращается к модели',async()=>{
 const cfg={aiKey:'stub',model:'example',aiURL:'https://example.org/chat'};
 const req={mode:'local',source:'Messenger',body:'Собрание завтра. Подготовить отчёт.',question:'Когда собрание?'};
 const user={id:'a'};
 let calls=0;
 const mock=async(url,opts)=>{
  calls++;assert.equal(JSON.parse(opts.body).model,cfg.model);
  return Response.json({choices:[{message:{content:'Завтра.'}}]});
 };
 assert.match((await assist(user,req,cfg,mock)).answer,/Собрание/);
 req.mode='gateway';
 await assert.rejects(assist(user,req,cfg,mock),status(409));
 assert.equal(calls,0);
 assert.equal((await assist(user,{...req,confirm:true},cfg,mock)).answer,'Завтра.');
 assert.equal(calls,1);
});

test('Mango ID · возвращает в рабочее пространство после входа',()=>{
 for(const path of ['/work','/lab','/ops','/admin/apps','/admin/configuration','/admin/antivirus'])
  assert.equal(loginPath(loginPath(path)),path);
 for(const path of ['/work/unknown','https://example.org','//example.org',null,undefined])
  assert.equal(loginPath(path),'/');
});

test('Название календаря и доски меняет владелец, сохраняя встречи, карточки и участников',t=>{
 const {db,a,b,c,space}=setup(t);
 const previous=db.state(a).spaces[0].title;
 const update={action:'rename',space,previous,title:'  Команда фестиваля  '};
 const start=Date.now()+3600000;
 db.mutate(a,{action:'event',space,title:'Показ',start,end:start+60000});
 db.mutate(a,{action:'card',space,x:12,y:40,color:'mint',body:'Афиша'});
 db.mutate(a,{action:'invite',space,to:b.address});
 assert.throws(()=>db.mutate(b,update),status(403));
 db.mutate(b,{action:'accept',space});
 assert.throws(()=>db.mutate(b,update),status(403));
 assert.throws(()=>db.mutate(c,update),status(403));
 for(const title of ['  ','две\nстроки','x'.repeat(73)])assert.throws(()=>db.mutate(a,{...update,title}),status(422));
 const before=db.state(b,space);
 assert.deepEqual(db.mutate(a,update),{space});
 db.mutate(a,update);
 assert.throws(()=>db.mutate(a,{...update,title:'Другая версия'}),status(409));
 const after=db.state(b,space);
 assert.equal(after.spaces.find(s=>s.id===space).title,'Команда фестиваля');
 for(const key of ['events','cards','members'])assert.deepEqual(after[key],before[key]);
 assert.equal(db.state(b).spaces.find(s=>s.mine).title,previous);
});
