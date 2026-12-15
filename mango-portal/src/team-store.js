import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {mkdirSync,chmodSync} from 'node:fs';
import {join} from 'node:path';

export const domain='mail.mangoecosystem.ru';
export class Problem extends Error {
 constructor(message,status=422){super(message);this.status=status;}
}
export function ensure(value,message='Проверьте введённые данные',status=422){
 if(!value)throw new Problem(message,status);
}
export function field(text,max){
 ensure(typeof text==='string' && text.trim().length && text.length<=max && !text.includes('\0'));
 return text.trim();
}
const line=(text,max)=>{text=field(text,max);ensure(!/[\r\n]/.test(text));return text;};
const address=value=>{
 const s=line(value,180).toLowerCase();
 ensure(/^[a-z0-9][a-z0-9._+-]{0,63}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(s),'Проверьте адрес');
 return s;
};
const readID=n=>{ensure(Number.isSafeInteger(n)&&n>0);return n;};
const deny='Нет доступа или объект удалён';
const ident=s=>createHash('sha256').update(s).digest('hex');
export function openTeam(directory,{rooms=[],aliases={},outgoing=false,dailyUser=20,dailyTotal=200}={}){
 if(directory!==':memory:')mkdirSync(directory,{recursive:true,mode:0o700});
 const path=directory===':memory:'?directory:join(directory,'team.sqlite');
 const db=new DatabaseSync(path);
 if(path!==':memory:')chmodSync(path,0o600);
 db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=2500; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,address TEXT NOT NULL UNIQUE,name TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS notes(
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL REFERENCES accounts(id),
  title TEXT NOT NULL, collection TEXT NOT NULL, tags TEXT NOT NULL, body TEXT NOT NULL,
  updated INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1);
 CREATE INDEX IF NOT EXISTS library ON notes(owner,updated);
 CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, sender TEXT NOT NULL,recipient TEXT NOT NULL,
 subject TEXT NOT NULL,body TEXT NOT NULL,created INTEGER NOT NULL,read INTEGER DEFAULT 0,
 sender_deleted INTEGER DEFAULT 0, recipient_deleted INTEGER DEFAULT 0, delivery TEXT NOT NULL,
 stamp TEXT NOT NULL, UNIQUE(sender,stamp));
 CREATE INDEX IF NOT EXISTS inbox ON messages(recipient,id);
 CREATE INDEX IF NOT EXISTS sent ON messages(sender,id);
 CREATE TABLE IF NOT EXISTS spaces(id INTEGER PRIMARY KEY AUTOINCREMENT,title TEXT NOT NULL,owner TEXT NOT NULL REFERENCES accounts(id));
 CREATE TABLE IF NOT EXISTS team(space INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
 member TEXT REFERENCES accounts(id),accepted INTEGER NOT NULL,PRIMARY KEY(space,member));
 CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY AUTOINCREMENT,space INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
 owner TEXT REFERENCES accounts(id),title TEXT NOT NULL,start INTEGER NOT NULL,end INTEGER NOT NULL,room TEXT NOT NULL,details TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS reservations ON events(room,start,end);
 CREATE TABLE IF NOT EXISTS cards(id INTEGER PRIMARY KEY AUTOINCREMENT,space INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
 owner TEXT REFERENCES accounts(id),body TEXT NOT NULL,x INTEGER NOT NULL,y INTEGER NOT NULL,color TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS policy_log(
  revision INTEGER PRIMARY KEY AUTOINCREMENT,project TEXT NOT NULL,actor TEXT NOT NULL,
  changed INTEGER NOT NULL,per_user INTEGER,total INTEGER);
 CREATE INDEX IF NOT EXISTS policy_project ON policy_log(project,revision);
 CREATE TABLE IF NOT EXISTS ai_usage(person TEXT PRIMARY KEY,day INTEGER NOT NULL,hits INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS limits(person TEXT PRIMARY KEY,window INTEGER NOT NULL,hits INTEGER NOT NULL);
 PRAGMA max_page_count=16384;`);
 const get=(q,...a)=>db.prepare(q).get(...a);
 const all=(q,...a)=>db.prepare(q).all(...a);
 const run=(q,...a)=>db.prepare(q).run(...a);
 function change(fn){
  db.exec('BEGIN IMMEDIATE');
  try{const result=fn();db.exec('COMMIT');return result;}
  catch(e){db.exec('ROLLBACK');throw e;}
 }
 // The log and the active policy share one row, so changes cannot lose their audit record.
 function policy(project){
  ensure(project==='mail'||project==='ai');
  const last=get('SELECT * FROM policy_log WHERE project=? ORDER BY revision DESC LIMIT 1',project);
  const cap=project==='mail'?50:dailyUser;
  return {revision:last?.revision??0,cap,perUser:Math.min(last?.per_user??cap,cap),
   total:project==='ai'?Math.min(last?.total??dailyTotal,dailyTotal):null};
 }
 function history(project){
  return all('SELECT changed,substr(actor,1,10) AS operator,per_user,total FROM policy_log WHERE project=? ORDER BY revision DESC LIMIT 5',project);
 }
 function updatePolicy(project,operator,x){
  return change(()=>{
   const current=policy(project);
   ensure(x.revision===String(current.revision),'Лимиты уже изменились. Обновите страницу.',409);
   const parse=(s,max)=>{
    ensure(typeof s==='string'&&/^(0|[1-9][0-9]{0,6})$/.test(s)&&Number(s)<=max,'Укажите целое число в пределах лимита сервера');
    return Number(s);
   };
   ensure(x.mode==='reset'||x.mode==='save');
   const reset=x.mode==='reset';
   const user=reset?null:parse(x.perUser,current.cap);
   const total=reset||project==='mail'?null:parse(x.total,dailyTotal);
   run('INSERT INTO policy_log(project,actor,changed,per_user,total) VALUES(?,?,?,?,?)',
    project,ident(field(operator,255)),Date.now(),user,total);
  });
 }
 function account(session){
  const id=ident(field(session?.sub,255));
  let active=get('SELECT * FROM accounts WHERE id=?',id);
  if(active)return active;
  const local=Object.hasOwn(aliases,session.sub)?aliases[session.sub]:'u'+id.slice(0,16);
  ensure(/^[a-z0-9][a-z0-9._-]{0,50}$/.test(local));
  return change(()=>{
   active=get('SELECT * FROM accounts WHERE id=?',id);
   if(active)return active;
   const addr=address(local+'@'+domain);
   ensure(!get('SELECT 1 FROM accounts WHERE address=?',addr),'Адрес уже назначен',409);
   run('INSERT INTO accounts VALUES(?,?,?)',id,addr,String(session.name||'Mango').slice(0,96));
   const space=run('INSERT INTO spaces(title,owner) VALUES(?,?)','Мой календарь',id).lastInsertRowid;
   run('INSERT INTO team VALUES(?,?,1)',space,id);
   return get('SELECT * FROM accounts WHERE id=?',id);
  });
 }
 function membership(id,space,owner=false){
  const row=get('SELECT s.owner FROM team t JOIN spaces s ON t.space=s.id WHERE s.id=? AND t.member=? AND t.accepted=1',readID(space),id);
  ensure(row&&(!owner||row.owner===id),deny,403);
  return row.owner===id;
 }
 function state(user,selected){
  const {id,address:addr,name}=user;
  const spaces=all(`SELECT s.id,s.title,a.address AS organizer,s.owner=t.member AS mine,t.accepted
  FROM team t JOIN spaces s ON s.id=t.space JOIN accounts a ON a.id=s.owner
  WHERE t.member=? ORDER BY t.accepted DESC,s.id`,id);
  const space=selected||spaces.find(s=>s.mine)?.id;
  const mine=membership(id,space);
  const members=all(`SELECT a.address,a.name,t.accepted FROM team t JOIN accounts a ON a.id=t.member
  WHERE t.space=? AND (t.accepted=1 OR ?) ORDER BY a.name`,space,Number(mine));
  const events=all(`SELECT e.id,e.space,e.title,e.start,e.end,e.room,e.details,a.address AS organizer,
  e.owner=t.member OR s.owner=t.member AS canCancel FROM events e JOIN team t ON e.space=t.space JOIN spaces s ON s.id=t.space
  JOIN accounts a ON a.id=e.owner WHERE t.member=? AND t.accepted=1 AND e.space=? AND e.end>? ORDER BY e.start LIMIT 300`,id,space,Date.now()-30*86400000);
  const cards=all(`SELECT c.id,c.body,c.color,c.x,c.y,c.revision,(c.owner=? OR ?) AS canErase,a.name AS author FROM cards c JOIN accounts a ON a.id=c.owner
  WHERE c.space=? ORDER BY c.id`,id,Number(mine),space);
  const cols='id,sender,recipient,subject,created,delivery,read,substr(body,1,120) AS preview';
  const inbox=all('SELECT '+cols+' FROM messages WHERE recipient=? AND NOT recipient_deleted ORDER BY id DESC LIMIT 80',addr);
  const sent=all('SELECT '+cols+' FROM messages WHERE sender=? AND NOT sender_deleted ORDER BY id DESC LIMIT 80',addr);
  return {address:addr,name,spaces,space,members,events,cards,inbox,sent,rooms,external:outgoing};
 }
 function letter(user,id){
  const m=get(`SELECT id,sender,recipient,subject,body,created,delivery FROM messages WHERE id=?
   AND ((sender=? AND NOT sender_deleted) OR (recipient=? AND NOT recipient_deleted))`,readID(id),user.address,user.address);
  ensure(m,deny,404);return m;
 }
 function mail(from,to,data,external=false){
  const recipient=address(to),sender=address(from);
  const subject=line(data.subject,160),body=field(data.body,16000),stamp=line(data.stamp,150);
  if(external)ensure(!sender.endsWith('@'+domain),'Неверный внешний адрес',403);
  const old=get('SELECT id,recipient,subject,body FROM messages WHERE sender=? AND stamp=?',sender,stamp);
  if(old){
   ensure(old.recipient===recipient&&old.subject===subject&&old.body===body,'Повтор с другим содержимым',409);
   return old.id;
  }
  if(!external)ensure(get('SELECT count(*) AS n FROM messages WHERE sender=? AND created>?',sender,Date.now()-3600000).n<policy('mail').perUser,'Лимит отправки за час',429);
  const local=recipient.endsWith('@'+domain);
  if(local)ensure(get('SELECT id FROM accounts WHERE address=?',recipient),'Ящик пока не создан',404);
  else ensure(!external&&outgoing,'Внешняя доставка не настроена',503);
  return run(`INSERT INTO messages(sender,recipient,subject,body,created,delivery,stamp) VALUES(?,?,?,?,?,?,?)`,
   sender,recipient,subject,body,Date.now(),local?'delivered':'queued',stamp).lastInsertRowid;
 }
 function reserveAI(id,perUser,total,now=Date.now()){
  const day=Math.floor(now/86400000);
  const consume=(key,cap)=>{
   const row=get(`INSERT INTO ai_usage VALUES(?,?,1) ON CONFLICT(person) DO UPDATE SET
    day=excluded.day,hits=CASE WHEN ai_usage.day=excluded.day THEN hits+1 ELSE 1 END RETURNING hits`,key,day);
   ensure(row.hits<=cap,'Дневной лимит Mango AI исчерпан. Выдержка доступна без модели. Лимит обновится в 00:00 UTC.',429);
   return cap-row.hits;
  };
  return change(()=>{
   const p=policy('ai');
   return Math.min(consume('user:'+id,Math.min(perUser,p.perUser)),consume('global',Math.min(total,p.total)));
  });
 }
 function limit(id){
  const minute=Math.floor(Date.now()/60000);
  const row=get(`INSERT INTO limits VALUES(?,?,1) ON CONFLICT(person) DO UPDATE SET
  window=excluded.window,hits=CASE WHEN limits.window=excluded.window THEN hits+1 ELSE 1 END RETURNING hits`,id,minute);
  ensure(row.hits<=60,'Слишком много действий, подождите минуту',429);
 }
 function notes(user,id=null){
  if(id===null)return all('SELECT id,title,collection,tags,body,revision,updated FROM notes WHERE owner=? ORDER BY updated DESC,id DESC',user.id);
  const note=get('SELECT id,title,collection,tags,body,revision,updated FROM notes WHERE owner=? AND id=?',user.id,readID(Number(id)));
  ensure(note,deny,404);return note;
 }
 function writeNote(user,x){
  const owner=user.id;
  if(x.id!==undefined||x.action==='removeNote'){
   const current=notes(user,readID(x.id));
   ensure(current.revision===x.revision,'Заметка изменилась. Скопируйте правки и обновите страницу.',409);
   if(x.action==='removeNote'){
    run('DELETE FROM notes WHERE id=? AND owner=?',x.id,owner);
    return {};
   }
  }
  const body=field(x.body,12000);
  const usage=get('SELECT count(*) AS n,coalesce(sum(length(body)),0) AS chars FROM notes WHERE owner=? AND id<>?',owner,x.id??0);
  ensure(usage.n<100&&usage.chars+body.length<=120000,'В библиотеке можно хранить 100 заметок и до 120 000 знаков.',409);
  const values=[line(x.title,120),line(x.collection,60),x.tags?line(x.tags,180):'',body,Date.now(),owner];
  if(x.id===undefined){
   return {id:run('INSERT INTO notes(title,collection,tags,body,updated,owner) VALUES(?,?,?,?,?,?)',...values).lastInsertRowid};
  }
  run('UPDATE notes SET title=?,collection=?,tags=?,body=?,updated=?,revision=revision+1 WHERE owner=? AND id=?',...values,x.id);
  return {id:x.id};
 }
 function mutate(user,x){
  const id=user.id,addr=user.address;
  limit(id);
  return change(()=>{
   if(['saveNote','removeNote'].includes(x.action))return writeNote(user,x);
   if(x.action==='send'){
    ensure(/^[\da-f-]{36}$/i.test(x.stamp),'Нет номера отправки');
    return {id:mail(addr,x.to,x)};
   }
   if(x.action==='read'){
    const m=letter(user,x.id);
    run('UPDATE messages SET read=1 WHERE id=? AND recipient=?',m.id,addr);
    return m;
   }
   if(x.action==='delete'){
    const m=letter(user,x.id),sent=x.folder==='sent';
    ensure((sent?m.sender:m.recipient)===addr,deny,403);
    run(sent?'UPDATE messages SET sender_deleted=1 WHERE id=?':'UPDATE messages SET recipient_deleted=1 WHERE id=?',m.id);
    return {};
   }
   if(x.action==='create'){
    ensure(get('SELECT count(*) AS n FROM spaces WHERE owner=?',id).n<30,'Слишком много календарей');
    const space=run('INSERT INTO spaces(title,owner) VALUES(?,?)',line(x.title,72),id).lastInsertRowid;
    run('INSERT INTO team VALUES(?,?,1)',space,id);return {space};
   }
   const space=readID(x.space);
   if(['accept','decline','leave'].includes(x.action)){
    if(x.action==='leave'){
     ensure(!membership(id,space),'Владелец не может покинуть календарь');
     run('DELETE FROM team WHERE space=? AND member=?',space,id);
    }else{
     const result=run(x.action==='accept'?'UPDATE team SET accepted=1 WHERE space=? AND member=? AND accepted=0':
     'DELETE FROM team WHERE space=? AND member=? AND accepted=0',space,id);
     ensure(result.changes===1,deny,403);
     if(x.action==='accept')return {space};
    }
    return {};
   }
   const owner=membership(id,space);
   if(x.action==='rename'){
    ensure(owner,deny,403);
    const title=line(x.title,72),previous=line(x.previous,72);
    const result=run('UPDATE spaces SET title=? WHERE id=? AND owner=? AND title=?',title,space,id,previous);
    if(!result.changes){
     // A retry of the same edit is harmless. Do not overwrite a newer name.
     ensure(get('SELECT title FROM spaces WHERE id=?',space)?.title===title,
      'Название уже изменилось. Обновите страницу и повторите.',409);
    }
    return {space};
   }
   if(['invite','remove'].includes(x.action)){
    ensure(owner,deny,403);
    const person=get('SELECT id FROM accounts WHERE address=?',address(x.to));
    ensure(person&&person.id!==id,'Укажите другого участника Mango Mail');
    if(x.action==='remove')run('DELETE FROM team WHERE space=? AND member=?',space,person.id);
    else{
     ensure(get('SELECT count(*) AS n FROM team WHERE space=?',space).n<100,'До 100 участников');
     ensure(get('SELECT count(*) AS n FROM team WHERE member=? AND accepted=0',person.id).n<50,'Недоступно');
     run('INSERT OR IGNORE INTO team VALUES(?,?,0)',space,person.id);
    }
    return {};
   }
   if(x.action==='event'){
    const start=readID(x.start),end=readID(x.end),room=x.room||'';
    ensure(end>start&&start>=Date.now()-60000&&start<Date.now()+366*86400000&&end-start<=86400000,'Выберите будущую встречу длительностью до суток');
    if(room){
     ensure(rooms.includes(room),'Нет такой переговорной');
     ensure(!get('SELECT 1 FROM events WHERE room=? AND start<? AND end>?',room,end,start),'Переговорная уже занята',409);
    }
    ensure(get('SELECT count(*) AS n FROM events WHERE owner=? AND start>?',id,Date.now()).n<100,'До 100 будущих встреч');
    const event=run('INSERT INTO events(space,owner,title,start,end,room,details) VALUES(?,?,?,?,?,?,?)',
     space,id,line(x.title,140),start,end,room,x.details?field(x.details,1500):'').lastInsertRowid;
    return {id:event};
   }
   if(x.action==='cancel'){
    ensure(run('DELETE FROM events WHERE id=? AND space=? AND (owner=? OR ?)',readID(x.id),space,id,Number(owner)).changes===1,deny,403);
    return {};
   }
   if(x.action==='card'){
    ensure(['mint','sand','sky','rose'].includes(x.color));
    for(const v of [x.x,x.y])ensure(Number.isInteger(v)&&v>=0&&v<=1000);
    const body=field(x.body,360);
    if(x.id){
     ensure(run('UPDATE cards SET body=?,color=?,x=?,y=?,revision=revision+1 WHERE id=? AND space=? AND revision=?',
      body,x.color,x.x,x.y,readID(x.id),space,readID(x.revision)).changes===1,'Карточка изменилась. Обновите доску',409);
    }else{
     ensure(get('SELECT count(*) AS n FROM cards WHERE space=?',space).n<80,'До 80 карточек на доске');
     run('INSERT INTO cards(space,owner,body,x,y,color) VALUES(?,?,?,?,?,?)',space,id,body,x.x,x.y,x.color);
    }
    return {};
   }
   if(x.action==='erase'){
    ensure(run('DELETE FROM cards WHERE id=? AND space=? AND revision=? AND (owner=? OR ?)',readID(x.id),space,readID(x.revision),id,Number(owner)).changes===1,'Удалить может автор или владелец доски',403);
    return {};
   }
   throw new Problem('Неизвестное действие');
  });
 }
 function relay(x){
  if(x.action==='incoming')return change(()=>({id:mail(x.from,x.to,x,true)}));
  // Lease expiry returns an unfinished job. The transport must deduplicate by stamp.
  if(x.action==='next')return change(()=>{
   db.exec('CREATE TABLE IF NOT EXISTS lease(id INTEGER PRIMARY KEY,token TEXT,expires INTEGER)');
   const m=get(`SELECT id,recipient,sender,subject,body,stamp FROM messages WHERE delivery='queued' AND id NOT IN (SELECT id FROM lease WHERE expires>?) ORDER BY id LIMIT 1`,Date.now());
   if(!m)return {};
   const token=randomUUID();
   run('INSERT OR REPLACE INTO lease VALUES(?,?,?)',m.id,token,Date.now()+120000);
   return {...m,token};
  });
  ensure(x.action==='delivered'||x.action==='failed');
  return change(()=>{
   ensure(run('DELETE FROM lease WHERE id=? AND token=?',readID(x.id),line(x.token,64)).changes===1,deny,409);
   run('UPDATE messages SET delivery=? WHERE id=?',x.action,x.id);
   return {};
  });
 }
 // Keep the administrative view separate from message bodies, addresses and user prompts.
 function summary(kind,now=Date.now()){
  if(kind==='ai'){
   const day=Math.floor(now/86400000);
   return {
    hits:get("SELECT hits FROM ai_usage WHERE day=? AND person='global'",day)?.hits??0,
    users:get("SELECT count(*) AS n FROM ai_usage WHERE day=? AND person LIKE 'user:%'",day).n
   };
  }
  ensure(kind==='mail');
  return {
   ...get(`SELECT (SELECT count(*) FROM accounts) AS accounts,(SELECT count(*) FROM spaces) AS spaces,
     (SELECT count(*) FROM events) AS events,(SELECT count(*) FROM cards) AS cards`),
   ...get(`SELECT count(*) AS total,count(*) FILTER(WHERE delivery='delivered') AS delivered,
     count(*) FILTER(WHERE delivery='queued') AS queued,count(*) FILTER(WHERE delivery='failed') AS failed FROM messages`)
  };
 }
 return {account,state,mutate,notes,letter,limit,reserveAI,relay,summary,policy,history,updatePolicy,close:()=>db.close()};
}
