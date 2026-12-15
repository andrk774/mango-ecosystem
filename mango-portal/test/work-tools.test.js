import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openTeam} from '../src/team-store.js';
import {workTools} from '../src/work-tools.js';
import {loginPath} from '../src/login-path.js';
import {createTeam} from '../src/team.js';
import {runFlow,compareJobs} from '../public/work-core.js';
import {processPhoto,analyse} from '../public/photo.js';
import {createOps} from '../src/ops-history.js';
import {createReviews,diagnose} from '../src/reviews.js';
import {adminDocument,adminMount} from '../src/admin-console.js';

const origin='https://portal.example',owners=new Set(['admin']),owner={sub:'admin',csrf:'token'};
const denied=status=>err=>err.status===status;
async function request(route,path,user,form,from=origin){
 const req=Readable.from(form?[Buffer.from(new URLSearchParams(form).toString())]:[]);
 req.method=form?'POST':'GET';req.headers={origin:from,'content-type':'application/x-www-form-urlencoded'};
 const res={writeHead(code,headers){Object.assign(this,{code,headers});},end(text){this.text=text;},setHeader(){}};
 assert.equal(await route(req,res,new URL(path,origin),user),true);
 return res;
}
test('Инструменты требуют Mango ID, возвращаются после входа и не кешируют страницы',async t=>{
 const team=createTeam(origin,{directory:':memory:'});t.after(team.close);
 for(const path of Object.keys(workTools)){
  assert.equal(loginPath(path),path);
  assert.equal((await request(team,path,null)).headers.Location,'/login?next='+path);
  const page=await request(team,path,owner);
  assert.equal(page.code,200);assert.match(page.headers['Cache-Control'],/no-store/);
  assert.match(page.text,/work-tools\.js/);
 }
 assert.equal((await request(team,'/work/notes',null)).code,401);
 assert.equal((await request(team,'/work/do',owner,{action:'saveNote'})).code,403);
});
test('Knowledge · владелец, ограничение длины, конкурентные изменения, удаление',t=>{
 const db=openTeam(':memory:');t.after(db.close);
 const a=db.account(owner),b=db.account({sub:'reader'});
 const note={action:'saveNote',title:'Планы',body:'## Дела',collection:'Личное',tags:'май'};
 const {id}=db.mutate(a,note);
 assert.deepEqual(db.notes(b),[]);
 assert.equal(db.notes(a,id).body,note.body);
 assert.throws(()=>db.notes(b,id),denied(404));
 assert.throws(()=>db.mutate(b,{...note,id,revision:1}),denied(404));
 assert.throws(()=>db.mutate(a,{...note,body:'x'.repeat(12001)}),denied(422));
 db.mutate(a,{...note,id,revision:1,title:'Вторая версия'});
 assert.throws(()=>db.mutate(a,{...note,id,revision:1}),denied(409));
 assert.throws(()=>db.mutate(a,{action:'removeNote',id,revision:1}),denied(409));
 assert.equal(db.notes(a)[0].title,'Вторая версия');
 db.mutate(a,{action:'removeNote',id,revision:2});
 assert.deepEqual(db.notes(a),[]);
});
test('Orchestrator · порядок, промежуточный результат, одна модель и остановка',async()=>{
 const stages=[];let calls=0;
 const model=async(input,q)=>{calls++;assert.equal(input,'Срок завтра');assert.equal(q,'срок');return 'Ответ';};
 const result=await runFlow(['tidy','unique','match','model','list'],' Срок  завтра \nСрок завтра\nКоллеги','срок',model,(_,step)=>stages.push(step));
 assert.equal(result,'- [ ] Ответ');assert.equal(stages.length,5);
 await assert.rejects(runFlow(['model','model'],'input','q',model));
 await assert.rejects(runFlow(['model','bad'],'input','q',model));
 await assert.rejects(runFlow(['match','model'],'input','missing',model));
 assert.equal(calls,1);
 assert.match(await runFlow(['summary'],'Список задач.','задачи'),/Список/);
});
test('Career · сортировка по словам из требований с поддержкой C# и Go',()=>{
 const [best,next]=compareJobs('C# и Go, PostgreSQL','Python\nDocker Go\n---\nРазработка\nGo C# PostgreSQL');
 assert.equal(best.title,'Разработка');assert.equal(best.score,100);assert.equal(next.score,50);
 assert.deepEqual(next.missing,['docker']);assert.throws(()=>compareJobs('','Тест'));
});
test('Enhance и Vision · освещение, палитра, прозрачность и отсутствие накопления фильтров',()=>{
 const input=new Uint8ClampedArray([50,50,50,255,100,100,100,255,0,0,255,0]);
 const stats=analyse(input);
 assert.deepEqual(stats.colors,['#323232','#646464']);assert.equal(stats.low,50);assert.equal(stats.high,100);
 assert.throws(()=>analyse([1,2,3,0]));
 const output=new Uint8ClampedArray(input.length);
 const apply=light=>processPhoto(input,output,3,{light,contrast:0,color:0,sharp:0});
 apply(40);assert.equal(output[0],90);assert.equal(output[11],0);
 apply(0);assert.deepEqual(output,input);
});
test('Cloud Doctor · пороги, свежесть, права и скрытие служебных полей',async()=>{
 const at=Date.now(),checks={api:{ok:true,ms:1500},jobs:{ok:false,incident:true},files:{ok:false},db:{ok:true,detail:'private'}};
 const create=checkedAt=>createOps({owners,origin,redis:{get:async()=>null},now:()=>new Date(at),readStatus:()=>({checkedAt:new Date(checkedAt).toISOString(),checks})});
 const path='/ops/doctor';
 assert.equal(loginPath(path),path);
 assert.equal((await request(create(at),path,{sub:'user',isOps:true})).code,403);
 const fresh=(await request(create(at),path,owner)).text;
 assert.match(fresh,/Долгий ответ/);assert.match(fresh,/3 из 4/);assert.doesNotMatch(fresh,/private/);
 for(const when of [at-180001,at+60001]){
  const stale=(await request(create(when),path,owner)).text;
  assert.match(stale,/Нет свежих показателей/);assert.doesNotMatch(stale,/Отклонений в замере нет/);
 }
 assert.equal(diagnose({checks:[{state:'up',ms:1499}]}).counts.up,1);
});
test('Журналы · права, CSRF, повтор, история, конфликт, сохранение и изоляция разделов',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'mango-reviews-'));
 let route=createReviews({owners,origin,directory});
 t.after(()=>{route.close();rmSync(directory,{recursive:true,force:true});});
 const path='/ops/audit',second='/ops/bulletins';
 for(const name of [path,second]){
  assert.equal(loginPath(name),name);
  assert.equal((await request(route,name,null)).code,303);
  assert.equal((await request(route,name+'?format=json',{sub:'user',isOps:true})).code,403);
 }
 const add={stamp:randomUUID(),action:'add',state:'open',csrf:owner.csrf,title:'<script>alert(1)</script>',source:'Протокол',person:'Платформа',priority:'high',due:'2026-12-07',body:'Критерий'};
 assert.equal((await request(route,path,owner,add,'https://other.example')).code,403);
 assert.equal((await request(route,path,owner,{...add,csrf:'x'})).code,403);
 assert.equal((await request(route,path,owner,{...add,due:'2026-02-30'})).code,422);
 for(let i=0;i<2;i++)assert.equal((await request(route,path,owner,add)).headers.Location,path+'#record-1');
 assert.equal((await request(route,path,owner,{...add,title:'Другая запись'})).code,409);
 assert.equal((await request(route,second,owner,add)).code,409);
 const html=(await request(route,path,owner)).text;
 assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);
 assert.ok(adminDocument(html,path).includes('action="'+adminMount+path+'"'));
 const edit={stamp:randomUUID(),action:'change',csrf:owner.csrf,id:'1',version:'1',state:'done',body:'Выполнено'};
 assert.equal((await request(route,second,owner,edit)).code,409);
 assert.equal((await request(route,path,owner,edit)).code,303);
 assert.equal((await request(route,path,owner,{...edit,stamp:randomUUID()})).code,409);
 route.close();route=createReviews({owners,origin,directory});
 const records=JSON.parse((await request(route,path+'?format=json',owner)).text);
 assert.equal(records.length,1);assert.deepEqual(records[0].history.map(x=>x.state),['done','open']);
 assert.deepEqual(JSON.parse((await request(route,second+'?format=json',owner)).text),[]);
});
