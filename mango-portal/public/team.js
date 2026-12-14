'use strict';
const $=selector=>document.querySelector(selector),modal=$('#modal'),root=$('#content');
const csrf=$('meta[name=csrf]').content;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>new Date(n).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',year:'numeric'});
const action=(key,label,id='',style='')=>`<button type="button" class="${style}" data-do="${key}" data-id="${esc(id)}">${esc(label)}</button>`;
const field=(label,key,type='text',value='',max=140)=>`<label>${label}<input name="${key}" type="${type}" maxlength="${max}" value="${esc(value)}" required></label>`;
const area=(label,key,value='',max=16000)=>`<label>${label}<textarea name="${key}" required maxlength="${max}">${esc(value)}</textarea></label>`;
const options=(values,current)=>values.map(([id,name])=>`<option value="${esc(id)}" ${id===current?'selected':''}>${esc(name)}</option>`).join('');
const empty=(icon,text)=>`<div class="empty"><i>${icon}</i><p>${text}</p></div>`;
const hero=(title,info,tools='')=>`<div class="hero"><div class="line"><h1>${title}</h1>${tools}</div><p>${info}</p></div>`;
const source={Mail:'Почта',Calendar:'Календарь',Board:'Доска',Messenger:'Messenger',CloudBox:'CloudBox',SocialNet:'SocialNet'};
let state,space=0,folder='inbox',letter=null,saveAction,busy=false,version=0,drag=null;
let month=new Date(),day='',draft='',kind='Mail',answer='',question='Выдели главное и перечисли следующие шаги';
const view=()=>['calendar','board','people','ai'].includes(location.hash.slice(1))?location.hash.slice(1):'mail';
const notice=text=>{$('#toast').textContent=text;};
const active=()=>state.spaces.find(s=>s.id===space);
const selectSpace=()=>`<label>Календарь и доска<select id="space">${options(state.spaces.filter(s=>s.accepted).map(s=>[s.id,s.title+' · '+s.organizer]),space)}</select></label>`;
const stamp=n=>{const d=new Date(n);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const nowDay=n=>stamp(n).slice(0,10);
async function api(data){
 const r=await fetch(data?'/work/do':'/work/state?space='+space,{method:data?'POST':'GET',cache:'no-store',
  headers:data?{'Content-Type':'application/json','X-CSRF-Token':csrf}:{},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(36000)});
 if(r.status===401){location.replace('/login?next=/work');throw Error('Войдите снова');}
 const body=await r.json();if(!r.ok)throw Error(body.error||'Ошибка');return body;
}
async function reload(quiet=false){
 const rev=++version;
 try{
  const data=await api();
  if(rev!==version)return;
  if(quiet&&(modal.open||drag||view()!=='board'))return;
  if(quiet&&JSON.stringify(state)===JSON.stringify(data))return;
  const x=$('#canvas')?.scrollLeft||0,y=$('#canvas')?.scrollTop||0;
  state=data;space=data.space;render();
  if($('#canvas'))$('#canvas').scrollTo(x,y);
 }catch(e){if(rev===version){notice(e.message);if(space){space=0;state=null;root.textContent='Обновите рабочее пространство';}}}
}
async function change(body,message='Готово'){
 const result=await api(body);
 if(result.space)space=result.space;
 if(['decline','leave'].includes(body.action))space=0;
 if(body.action==='delete')letter=null;
 await reload();notice(message);
}
function edit(title,fields,submit,callback){
 $('#heading').textContent=title;$('#fields').innerHTML=fields;$('#issue').textContent='';
 $('#submit').textContent=submit;saveAction=callback;modal.showModal();
}
$('#close').onclick=()=>{if(!busy)modal.close();};
modal.oncancel=e=>{if(busy)e.preventDefault();};
$('#editor').onsubmit=async e=>{
 e.preventDefault();if(busy)return;
 busy=true;$('#submit').disabled=true;
 try{await saveAction(Object.fromEntries(new FormData(e.currentTarget)));modal.close();}
 catch(error){$('#issue').textContent=error.message;}
 finally{busy=false;$('#submit').disabled=false;}
};
const delivery={queued:'Ожидает отправки',delivered:'Доставлено внутри Mango',failed:'Не доставлено'};
function mailbox(){
 const header=hero('Mango Mail',state.external?'Внешняя доставка подключена.':'Письма внутри Mango · внешняя почта ещё не подключена',action('compose','Написать письмо','','primary'));
 if(letter)return header+`<article class="panel stack"><div class="line">${action('back','← К списку')}<small>${fmt(letter.created)}</small></div><h2>${esc(letter.subject)}</h2><p>От кого · ${esc(letter.sender)}<br>Кому · ${esc(letter.recipient)}</p><p class="body">${esc(letter.body)}</p>
 <div class="actions">${action('reply','Ответить')+action('summarize','В Mango AI')+action('delete','Удалить у меня')}</div></article>`;
 return header+`<div class="tabs">${action('inbox','Входящие','',''+(folder==='inbox'?'active':''))+action('sent','Отправленные','',folder==='sent'?'active':'')}</div>
 <section class="panel feed">${state[folder].map(m=>`<button class="letter ${!m.read&&folder==='inbox'?'unread':''}" data-do="letter" data-id="${m.id}"><span>${esc(folder==='inbox'?m.sender:m.recipient)}</span><span><b>${esc(m.subject)}</b>${esc(m.preview)}</span><small>${fmt(m.created)}${folder==='sent'?'<br>'+esc(m.delivery==='delivered'&&!m.recipient.endsWith('@mail.mangoecosystem.ru')?'Передано почтовому шлюзу':delivery[m.delivery]):''}</small></button>`).join('')||empty('✉','Здесь появятся ваши письма.')}</section><small>Показаны последние 80 писем.</small>`;
}
function people(){
 const owner=active().mine;
 return hero('Команда','Участники совместно ведут календарь и работают на доске. Письма остаются личными.',action('create','Новый календарь','','primary'))+
 state.spaces.filter(s=>!s.accepted).map(s=>`<article class="panel stack"><h2>Приглашение · ${esc(s.title)}</h2><p>${esc(s.organizer)}</p><div class="actions">${action('accept','Принять',s.id)+action('decline','Отклонить',s.id)}</div></article>`).join('')+
 `<div class="panel stack">${selectSpace()}<div class="line"><h2>Участники</h2>${owner?action('invite','Пригласить'):action('leave','Покинуть')}</div>
 ${state.members.map(m=>`<div class="person"><strong>${esc(m.name)} ${!m.accepted?'· ожидает':''}</strong><p>${esc(m.address)}</p><div class="actions">${m.address!==state.address?action('write','Письмо',m.address)+(owner?action('remove','Убрать',m.address):''):'Ваша учётная запись'}</div></div>`).join('')}</div>`;
}
function calendar(){
 const start=new Date(month.getFullYear(),month.getMonth(),1);
 const end=new Date(month.getFullYear(),month.getMonth()+1,0);
 let grid='<span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span>Сб</span><span>Вс</span>'+'<i></i>'.repeat((start.getDay()+6)%7);
 const list=state.events.filter(x=>x.space===space);
 for(let d=1;d<=end.getDate();d++){
  const date=nowDay(new Date(start.getFullYear(),start.getMonth(),d)),n=list.filter(x=>nowDay(x.start)===date).length;
  grid+=`<button data-do="day" data-id="${date}" class="${day===date?'primary':n?'booked':''} ${date===nowDay(Date.now())?'today':''}">${d}${n?'<span>• '+n+'</span>':''}</button>`;
 }
 const events=list.filter(x=>day?nowDay(x.start)===day:x.start>=start.getTime()&&x.start<new Date(month.getFullYear(),month.getMonth()+1,1).getTime());
 return hero('Календарь','Время указано для вашего часового пояса. Бронь доступна только на свободное время.',action('event','Создать встречу','','primary'))+
 `<section class="panel stack">${selectSpace()}<div class="line">${action('prev','←')}<h2>${esc(month.toLocaleDateString('ru',{month:'long',year:'numeric'}))}</h2>${action('next','→')}</div><div class="calendar">${grid}</div></section>
 <section class="panel stack"><div class="line"><h2>${day?esc(day):'Встречи месяца'}</h2>${day?action('day','Весь месяц'):''}</div>
 ${events.map(e=>`<article class="event"><time>${fmt(e.start)} — ${fmt(e.end)}</time><h2>${esc(e.title)}</h2><p>${esc(e.room||'Без переговорной')} · ${esc(e.organizer)}</p><p>${esc(e.details)}</p>
 <div class="actions">${action('ics','Скачать .ics',e.id)+action('agenda','В Mango AI',e.id)+(e.canCancel?action('cancel','Отменить встречу',e.id):'')}</div></article>`).join('')||empty('▦','Нет встреч на выбранные даты.')}</section>`;
}
function board(){
 return hero('Общая доска','Перетаскивайте карточки или нажмите для редактирования. Обновление каждые 8 секунд.',action('newcard','Добавить идею','','primary'))+
 `<div class="tools">${selectSpace()}${action('ideas','Итоги в Mango AI')}</div><div id="canvas"><div id="sheet">${state.cards.map(c=>`<button class="sticky ${esc(c.color)}" data-id="${c.id}" data-do="card"><span>${esc(c.body)}</span><small>${esc(c.author)}</small></button>`).join('')||empty('▤','Нажмите «Добавить идею», чтобы начать.')}</div></div>`;
}
function ai(){
 return hero('Mango AI',state.gateway?'Доступны локальная выдержка и отдельный запрос к подключённой модели.':'Локальная выдержка выбирает важные предложения. Генеративный шлюз пока не настроен.')+
 `<form class="panel stack" id="ai"><label>Источник<select name="source">${options(Object.entries(source),kind)}</select></label>
 <p>Вставьте выбранный текст из чата, публикации или документа. Можно открыть текстовый файл. Автоматического чтения аккаунтов нет.</p>
 <input type="file" accept=".txt,.md" aria-label="Открыть текстовый файл" id="file">${area('Текст для анализа','body',draft,12000)}${field('Тема или вопрос','question','text',question,600)}
 <div class="actions"><button class="primary" value="local">Сделать выдержку</button>${state.gateway?'<button value="gateway">Спросить модель</button>':''}</div></form>
 ${answer?`<div class="panel stack"><h2>Результат</h2><pre>${esc(answer)}</pre>${action('share','В черновик письма')}</div>`:''}`;
}
function render(){
 if(!state)return;
 for(const a of document.querySelectorAll('nav a')){if(a.hash==='#'+view())a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
 $('#name').textContent=state.name;$('#addr').textContent=state.address;
 $('#badge').textContent=state.inbox.filter(m=>!m.read).length||'';
 root.innerHTML=({mail:mailbox,calendar,people,board,ai})[view()]();
 if($('#space'))$('#space').onchange=e=>{space=Number(e.target.value);day='';void reload();};
 for(const el of root.querySelectorAll('.sticky'))attachCard(el);
 if($('#ai'))bindAI();
}
function attachCard(el){
 const c=state.cards.find(x=>x.id===+el.dataset.id);
 el.style.left=c.x*.95+'px';el.style.top=c.y*.71+'px';
 el.onpointerdown=e=>{if(!e.isPrimary||e.button!==0)return;el.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,id:c.id};};
 el.onpointermove=e=>{
  if(drag?.id!==c.id||!e.isPrimary)return;
  const bound=v=>Math.max(0,Math.min(1000,Math.round(v)));
  drag.nx=bound(c.x+(e.clientX-drag.x)/.95);drag.ny=bound(c.y+(e.clientY-drag.y)/.71);
  el.style.left=drag.nx*.95+'px';el.style.top=drag.ny*.71+'px';
 };
 el.onpointerup=e=>{
  if(drag?.id!==c.id)return;
  const {nx,ny}=drag;drag=null;
  if(nx==null||Math.abs(nx-c.x)+Math.abs(ny-c.y)<6)return;
  el.dataset.do='moved';
  change({...c,x:nx,y:ny,action:'card',space},'Карточка перемещена').catch(err=>{notice(err.message);void reload();});
 };
 el.onpointercancel=()=>{drag=null;render();};
}
function useText(label,text){
 kind=label;draft=text.slice(0,12000);answer='';location.hash='ai';
 if(text.length>12000)setTimeout(()=>notice('Для анализа взяты первые 12 000 знаков.'),100);
}
function bindAI(){
 const form=$('#ai');
 function store(){const f=new FormData(form);kind=f.get('source');draft=f.get('body');question=f.get('question');}
 form.oninput=store;
 $('#file').onchange=async e=>{
  const f=e.target.files[0];if(!f)return;
  if(f.size>48000||!/\.(txt|md)$/i.test(f.name)){notice('Выберите TXT или MD до 48 КБ');return;}
  const text=await f.text();if(text.length>12000){notice('Максимум 12 000 знаков');return;}
  form.elements.body.value=text;form.elements.source.value='CloudBox';store();
 };
 form.onsubmit=async e=>{
  e.preventDefault();store();const mode=e.submitter?.value||'local';
  if(busy||(mode==='gateway'&&!confirm('Передать этот текст и вопрос настроенному провайдеру ИИ?')))return;
  busy=true;notice('Обрабатываем…');
  try{const r=await api({action:'assist',source:kind,body:draft,question,mode,confirm:mode==='gateway'});answer=r.answer;render();notice('');}
  catch(e){notice(e.message);}finally{busy=false;}
 };
}

function exportEvent(event){
 const utc=n=>new Date(n).toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
 const value=s=>s.replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[,;]/g,'\\$&');
 const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Mango//Calendar//RU','BEGIN:VEVENT',
 'UID:meeting-'+event.id+'@mail.mangoecosystem.ru','DTSTAMP:'+utc(Date.now()),'DTSTART:'+utc(event.start),
 'DTEND:'+utc(event.end),'SUMMARY:'+value(event.title),'DESCRIPTION:'+value(event.details),
 'LOCATION:'+value(event.room),'END:VEVENT','END:VCALENDAR',''];
 // Fold by UTF-8 octets without breaking Cyrillic or emoji.
 const encoder=new TextEncoder();
 const text=lines.map(line=>{
  let out='',count=0;
  for(const c of line){
   const n=encoder.encode(c).length;
   if(count+n>75){out+='\r\n ';count=1;}
   out+=c;count+=n;
  }
  return out;
 }).join('\r\n');
 const link=document.createElement('a');
 link.download='mango-'+event.id+'.ics';link.href=URL.createObjectURL(new Blob([text],{type:'text/calendar;charset=utf-8'}));
 link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function compose(to='',title='',body=''){
 const stamp=crypto.randomUUID();
 edit('Новое письмо',field('Кому','to','email',to,180)+field('Тема','subject','text',title.slice(0,160),160)+area('Письмо','body',body)+
  (state.external?'':'<small>Укажите адрес участника, уже открывшего Mango Mail.</small>'),'Отправить',
  f=>change({...f,action:'send',stamp},f.to.toLowerCase().endsWith('@mail.mangoecosystem.ru')?'Письмо доставлено':'Письмо в очереди'));
}
function createEvent(){
 const next=new Date(Date.now()+3600000);next.setMinutes(0,0,0);
 const start=day&&day>nowDay(Date.now())?new Date(day+'T10:00').getTime():next.getTime();
 edit('Новая встреча',field('Название','title')+field('Начало','start','datetime-local',stamp(start))+
  field('Окончание','end','datetime-local',stamp(start+3600000))+
  `<label>Переговорная<select name="room">${options([['','Без переговорной'],...state.rooms.map(r=>[r,r])],'')}</select></label>
  <label>Описание<textarea name="details" maxlength="1500"></textarea></label>`,'Создать',async f=>{
   const start=new Date(f.start),end=new Date(f.end);
   await api({...f,action:'event',space,start:start.getTime(),end:end.getTime()});
   month=start;day=nowDay(start);await reload();notice('Встреча создана');
  });
}
function editCard(card){
 const colors=[['mint','Мята'],['sand','Песок'],['sky','Небо'],['rose','Роза']];
 const pos=state.cards.length%20;
 const meta=card?{id:card.id,revision:card.revision,x:card.x,y:card.y}:{x:15+(pos%5)*235,y:20+Math.floor(pos/5)*260};
 edit(card?'Карточка':'Новая идея',area('Текст','body',card?.body||'',360)+
  `<label>Цвет<select name="color">${options(colors,card?.color||colors[pos%4][0])}</select></label>`+
  (card?.canErase?'<button type="button" id="erase">Удалить карточку</button>':''),'Сохранить',
  async f=>{
   await change({...f,...meta,action:'card',space});
   if(!card)$('#canvas')?.scrollTo(meta.x*.95-25,meta.y*.71-25);
  });
 if($('#erase'))$('#erase').onclick=async()=>{
  if(busy||!confirm('Удалить карточку?'))return;
  busy=true;
  try{await change({...meta,action:'erase',space},'Карточка удалена');modal.close();}
  catch(e){$('#issue').textContent=e.message;}finally{busy=false;}
 };
}
root.onclick=async e=>{
 const button=e.target.closest('button[data-do]');if(!button||busy||!state)return;
 const {do:cmd,id}=button.dataset;
 notice('');
 busy=true;
 try{
  switch(cmd){
   case 'compose': case 'write':return compose(id);
   case 'reply':return compose(folder==='inbox'?letter.sender:letter.recipient,'Re: '+letter.subject);
   case 'share':return compose('','Итоги · '+source[kind],answer);
   case 'inbox': case 'sent':folder=cmd;letter=null;return render();
   case 'letter':
    letter=await api({action:'read',id:+id});
    if(folder==='inbox')state.inbox.find(x=>x.id===+id).read=1;
    return render();
   case 'back':letter=null;return render();
   case 'delete':if(confirm('Удалить письмо из этой папки?'))await change({action:cmd,id:letter.id,folder},'Письмо удалено');return;
   case 'summarize':return useText('Mail',letter.subject+'\n'+letter.body);
   case 'create':return edit('Новый календарь',field('Название','title','text','',72),'Создать',f=>change({action:cmd,...f}));
   case 'invite':return edit('Приглашение',field('Адрес Mango Mail','to','email','',180),'Пригласить',f=>change({action:cmd,space,...f},'Приглашение появится в разделе «Команда»'));
   case 'remove':case 'leave':if(confirm(cmd==='leave'?'Покинуть календарь и доску?':'Закрыть участнику доступ к календарю и доске?'))await change({action:cmd,space,to:id});return;
   case 'accept':case 'decline':await change({action:cmd,space:+id});return;
   case 'next':case 'prev':month=new Date(month.getFullYear(),month.getMonth()+(cmd==='next'?1:-1),1);day='';return render();
   case 'day':day=id;return render();
   case 'event':return createEvent();
   case 'cancel':if(confirm('Отменить встречу для всех участников?'))await change({action:cmd,id:+id,space},'Встреча отменена');return;
   case 'ics':case 'agenda':{
    const event=state.events.find(x=>x.id===+id);
    if(cmd==='ics')return exportEvent(event);
    return useText('Calendar',[event.title,fmt(event.start),event.room,event.details].join('\n'));
   }
   case 'newcard':return editCard();
   case 'card':return editCard(state.cards.find(x=>x.id===+id));
   case 'ideas':if(state.cards.length)return useText('Board',state.cards.map(c=>c.body).join('\n'));notice('Сначала добавьте идею');return;
  }
 }catch(e){notice(e.message);}finally{busy=false;}
};
$('#copy').onclick=async()=>{
 if(!state)return;
 try{await navigator.clipboard.writeText(state.address);notice('Адрес скопирован');}catch{notice(state.address);}
};
$('#refresh').onclick=()=>{if(!busy){letter=null;notice('');void reload();}};
window.addEventListener('hashchange',()=>{notice('');letter=null;render();});
setInterval(()=>{if(state&&!document.hidden&&view()==='board'&&!busy&&!modal.open&&!drag)void reload(true);},8000);
void reload();
