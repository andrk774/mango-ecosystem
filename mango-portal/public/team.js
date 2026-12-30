'use strict';
const $=selector=>document.querySelector(selector),modal=$('#modal'),root=$('#content');
const csrf=$('meta[name=csrf]').content;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const addressText=value=>esc(value).replace('@','<wbr>@');
const fmt=n=>new Date(n).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',year:'numeric'});
const paths={
 mail:'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 7l9 6 9-6',
 calendar:'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 14h1m3 0h1m3 0h.1M8 17h1m3 0h1',
 board:'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8v8m4-8v5m4-5v7',
 people:'M3 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M9.5 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 1 1 0-7ZM16 4.5a3.5 3.5 0 0 1 0 6.6M18 14.5a5 5 0 0 1 3.5 5.5',
 ai:'M10 3c1.6 7 2.1 7.5 9 9-6.9 1.5-7.4 2-9 9-1.5-7-2-7.5-8.5-9C8 10.5 8.5 10 10 3Zm9 0v5m-2.5-2.5h5m-2.5 11v4m-2-2h4',
 refresh:'M20 10a8.2 8.2 0 1 0-1.3 7M20 4v6h-6',
 copy:'M9 8h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Zm-6 8V5a2 2 0 0 1 2-2h10',
 rename:'m4 16 12-12a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4m-4 10h7',
 plus:'M12 5v14M5 12h14',
 down:'m6 9 6 6 6-6',check:'m4 12 5 5L20 6',
 invite:'M2 20v-1a5 5 0 0 1 5-5h3a5 5 0 0 1 5 5v1M8.5 4a3.5 3.5 0 1 1 0 7 3.5 3.5 0 1 1 0-7ZM19 7v6m-3-3h6',
 upload:'M12 16V3m-5 5 5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
 messenger:'M4 20l1-4a8 8 0 0 1-2-5c0-4.6 4-8 9-8s9 3.4 9 8-4 8-9 8a11 11 0 0 1-4-.8L4 20ZM8 10h8m-8 4h5',
 cloudbox:'M7 19a5 5 0 0 1-1.2-9.9 6.8 6.8 0 0 1 13.2 1.5A4.3 4.3 0 0 1 18 19H7Z',
 socialnet:'M7 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM21 5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM21 19a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm-14-8 9-5M7 13l9 5',
 close:'M6 6l12 12M6 18 18 6'
};
const icon=key=>paths[key]?`<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="${paths[key]}"/></svg>`:'';
for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=icon(el.dataset.icon);
const actionIcon={create:'plus',event:'plus',newcard:'plus',compose:'rename',write:'mail',invite:'invite',ideas:'ai',summarize:'ai',rename:'rename'};
const initials=name=>name.trim().split(/\s+/).slice(0,2).map(w=>Array.from(w)[0]).join('').toUpperCase();
const action=(key,label,id='',style='')=>`<button type="button" class="${style}" data-do="${key}" data-id="${esc(id)}">${icon(actionIcon[key])}${esc(label)}</button>`;
const field=(label,key,type='text',value='',max=140)=>`<label>${label}<input name="${key}" type="${type}" maxlength="${max}" value="${esc(value)}" required></label>`;
const area=(label,key,value='',max=16000)=>`<label>${label}<textarea name="${key}" required maxlength="${max}">${esc(value)}</textarea></label>`;
const options=(values,current)=>values.map(([id,name])=>`<option value="${esc(id)}" ${id===current?'selected':''}>${esc(name)}</option>`).join('');
const empty=(icon,text)=>`<div class="empty"><i>${icon}</i><p>${text}</p></div>`;
const hero=(title,info,tools='')=>`<div class="hero"><span class="hero-icon">${icon(view())}</span><div><h1>${title}</h1><p>${info}</p></div>${tools}</div>`;
const source={Mail:'Почта',Calendar:'Календарь',Board:'Доска',Messenger:'Messenger',CloudBox:'CloudBox',SocialNet:'SocialNet'};
let state,space=0,folder='inbox',letter=null,saveAction,busy=false,version=0,drag=null;
let month=new Date(),day='',draft='',kind='Mail',answer='',question='Выдели главное и перечисли следующие шаги';
const view=()=>['calendar','board','people','ai'].includes(location.hash.slice(1))?location.hash.slice(1):'mail';
const notice=text=>{$('#toast').textContent=text;};
const active=()=>state.spaces.find(s=>s.id===space);
function selectSpace(){
 const current=active();
 const subtitle=s=>s.mine?'Вы владелец':addressText(s.organizer);
 return `<div class="workspace">
 <span class="caption" id="pickLabel">Календарь и доска</span>
 <div class="workspace-controls">
 <details id="space">
 <summary aria-labelledby="pickLabel pickName">
 <span class="pick-icon">${icon('calendar')}</span>
 <span class="pick-name" id="pickName">${esc(current.title)}<small>${subtitle(current)}</small></span>${icon('down')}
 </summary>
 <div class="choices" role="group" aria-label="Доступные календари и доски">
 ${state.spaces.filter(s=>s.accepted).map(s=>`<button type="button" data-do="switch" data-id="${s.id}" aria-pressed="${s.id===space}">
 <span class="pick-name">${esc(s.title)}<small>${subtitle(s)}</small></span>${s.id===space?icon('check'):''}</button>`).join('')}
 </div>
 <button type="button" data-do="create" class="add-space">${icon('plus')}Новый календарь</button>
 </details>
 ${current.mine?action('rename','Изменить'):''}
 </div></div>`;
}
function bindSpace(){
 const picker=$('#space');
 const button=picker.querySelector('summary');
 picker.onkeydown=e=>{
  if(e.key==='Escape'&&picker.open){picker.open=false;button.focus();e.preventDefault();return;}
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();picker.open=true;
  const items=[...picker.querySelectorAll('button')],i=items.indexOf(e.target);
  const next=e.key==='ArrowDown'?i+1:(i<1?items.length-1:i-1);
  items[next%items.length].focus();
 };
 picker.onfocusout=e=>{if(e.relatedTarget&&!picker.contains(e.relatedTarget))picker.open=false;};
}
document.addEventListener('click',e=>{
 const picker=$('#space');
 if(picker?.open&&!picker.contains(e.target))picker.open=false;
});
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
  let data=await api();
  if(rev!==version)return;
  if(!state&&!space){
   let remembered;
   try{remembered=Number(sessionStorage.getItem('team:space'));}catch{}
   if(remembered!==data.space&&data.spaces.some(s=>s.id===remembered&&s.accepted)){
    space=remembered;data=await api();
    if(rev!==version)return;
   }
  }
  if(quiet&&(busy||modal.open||drag||$('#space')?.open||view()!=='board'))return;
  if(quiet&&JSON.stringify(state)===JSON.stringify(data))return;
  const x=$('#canvas')?.scrollLeft||0,y=$('#canvas')?.scrollTop||0;
  state=data;space=data.space;
  try{sessionStorage.setItem('team:space',String(space));}catch{}
  render();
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
 const members=state.members.map(m=>{
  const me=m.address===state.address;
  const role=!m.accepted?'Ожидает ответа':m.address===active().organizer?'Владелец':'Участник';
  return `<article class="person">
   <span class="avatar">${esc(initials(m.name))}</span>
   <div class="person-info"><strong>${esc(m.name)}</strong>${me?' <small>· Вы</small>':''}<p>${addressText(m.address)}</p></div>
   <span class="role">${esc(role)}</span>
   ${me?'':`<div class="actions">${action('write','Письмо',m.address)}${owner?action('remove','Убрать',m.address):''}</div>`}
  </article>`;
 }).join('');
 return hero('Команда','Общий календарь и доска для участников. Переписка остаётся личной.',action('create','Новый календарь','','primary'))+
 state.spaces.filter(s=>!s.accepted).map(s=>`<article class="panel stack"><h2>Приглашение · ${esc(s.title)}</h2><p>${esc(s.organizer)}</p><div class="actions">${action('accept','Принять',s.id)+action('decline','Отклонить',s.id)}</div></article>`).join('')+
 `<section class="panel">${selectSpace()}</section>
 <section class="panel members"><div class="line"><h2>Участники <span class="count">${state.members.filter(m=>m.accepted).length}</span></h2>${owner?action('invite','Пригласить'):action('leave','Покинуть')}</div>
 ${members}</section>`;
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
 <section class="panel stack"><div class="line"><h2>${day?new Date(day+'T12:00').toLocaleDateString('ru',{day:'numeric',month:'long',year:'numeric'}):'Встречи месяца'}</h2>${day?action('day','Весь месяц'):''}</div>
 ${events.map(e=>`<article class="event"><time>${fmt(e.start)} — ${fmt(e.end)}</time><h2>${esc(e.title)}</h2><p>${esc(e.room||'Без переговорной')} · ${esc(e.organizer)}</p><p>${esc(e.details)}</p>
 <div class="actions">${action('ics','Скачать .ics',e.id)+action('agenda','В Mango AI',e.id)+(e.canCancel?action('cancel','Отменить встречу',e.id):'')}</div></article>`).join('')||empty('▦','Нет встреч на выбранные даты.')}</section>`;
}
function board(){
 return hero('Общая доска','Перетаскивайте карточки или нажмите для редактирования. Обновление каждые 8 секунд.',action('newcard','Добавить идею','','primary'))+
 `<div class="tools">${selectSpace()}<a href="/work/live?space=${space}">Заметки и рисунки ↗</a>${action('ideas','Итоги в Mango AI')}</div><div id="canvas"><div id="sheet">${state.cards.map(c=>`<button class="sticky ${esc(c.color)}" data-id="${c.id}" data-do="card"><span>${esc(c.body)}</span><small>${esc(c.author)}</small></button>`).join('')||empty('▤','Нажмите «Добавить идею», чтобы начать.')}</div></div>`;
}
function materialPicker(){
 const rows=kind==='Mail'?[...state.inbox.map(m=>[m.id,'Входящие · '+m.subject]),...state.sent.map(m=>[m.id,'Отправленные · '+m.subject])]:
  kind==='Calendar'?state.events.map(ev=>[ev.id,fmt(ev.start)+' · '+ev.title]):
  kind==='Board'?state.cards.map(card=>[card.id,card.body]):null;
 if(!rows)return `<small>Откройте ${esc(source[kind])} в соседнем окне. Выделите нужный текст и перетащите его в область ниже.</small>`;
 if(!rows.length)return '<small>Нет доступных материалов в этом разделе.</small>';
 return `<div class="line"><label>Материал<select id="material">${rows.map(([id,label])=>`<option value="${id}">${esc(label.slice(0,90))}</option>`).join('')}</select></label>
 <button type="button" id="take">Использовать</button></div>`;
}
function ai(){
 const choices=Object.entries(source).map(([id,label])=>`<label>
 <input type="radio" name="source" value="${id}" ${id===kind?'checked':''}><span>${icon(id.toLowerCase())}${label}</span></label>`).join('');
 return hero('Mango AI',state.gateway?'Выделите главное в тексте или задайте вопрос модели.':'Выделите главное в тексте. Обработка проходит на сервере Mango.')+
 (state.workspaceUrl?`<a class="panel" href="${esc(state.workspaceUrl)}" target="_blank" rel="noopener noreferrer">Открыть Mango AI Workspace ↗</a>`:'')+
 `<form class="panel stack" id="ai">
 <fieldset><legend>Источник</legend><div class="sources">${choices}</div></fieldset>
 <div id="materials">${materialPicker()}</div>
 <div class="compose-text">
 <div class="line"><label for="document">Текст для анализа</label><small id="length">${draft.length} / 12 000</small></div>
 <textarea id="document" name="body" required maxlength="12000" placeholder="Вставьте сюда письмо, заметку или фрагмент переписки">${esc(draft)}</textarea>
 <label id="drop"><input class="visually-hidden" type="file" accept=".txt,.md" aria-label="Открыть текстовый файл" id="file">
 ${icon('upload')}<span id="fileLabel">Выбрать файл</span><small>TXT, MD · до 48 КБ</small></label>
 </div>
 <label>Тема или вопрос<textarea name="question" rows="1" maxlength="600" required>${esc(question)}</textarea></label>
 <div class="line"><div class="actions"><button class="primary" value="local">${icon('ai')}Сделать выдержку</button>${state.gateway?'<button value="gateway">Спросить модель</button>':''}</div>
 <small>Перед отправкой модели скроем распознанные контакты и номера. Проверьте текст вручную.</small></div></form>
 ${answer?`<div class="panel stack"><h2>Результат</h2><pre>${esc(answer)}</pre>${action('share','В черновик письма')}</div>`:''}`;
}
function render(){
 if(!state)return;
 for(const a of document.querySelectorAll('nav a')){if(a.hash==='#'+view())a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
 const bank=$('#bank');
 bank.hidden=!state.bankUrl;
 if(state.bankUrl)bank.href=state.bankUrl;
 else bank.removeAttribute('href');
 $('#avatar').textContent=initials(state.name);$('#name').textContent=state.name;$('#addr').innerHTML=addressText(state.address);$('#addr').title=state.address;
 $('#badge').textContent=state.inbox.filter(m=>!m.read).length||'';
 root.innerHTML=({mail:mailbox,calendar,people,board,ai})[view()]();
 if($('#space'))bindSpace();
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
 const input=form.elements.body,drop=$('#drop');
 function store(){
  kind=form.elements.source.value;draft=input.value;question=form.elements.question.value;
  $('#length').textContent=draft.length+' / 12 000';
 }
 form.oninput=e=>{
  store();
  if(e.target===input)$('#fileLabel').textContent='Выбрать файл';
  if(e.target.name==='source')$('#materials').innerHTML=materialPicker();
 };
 let reading=0;
 function fill(text){
  if(!form.isConnected||busy||!text?.trim()||text.includes('\0'))return;
  if(input.value.trim()&&input.value!==text&&!confirm('Заменить текущий текст выбранным материалом?'))return;
  input.value=text.slice(0,12000);store();answer='';render();
  notice(text.length>12000?'Взяты первые 12 000 знаков. Проверьте фрагмент.':'Материал добавлен. Проверьте текст перед обработкой.');
 }
 $('#materials').onclick=async e=>{
  if(e.target.id!=='take'||busy)return;
  const id=Number($('#material').value),label=kind,original=input.value;
  const seq=++reading;
  try{
   if(label==='Mail'){
    const m=await api({action:'read',id});
    if(kind===label&&reading===seq&&original===input.value)fill(m.subject+'\n'+m.body);
   }else if(label==='Calendar'){
    const ev=state.events.find(row=>row.id===id);
    if(ev)fill([ev.title,fmt(ev.start),ev.room,ev.details].join('\n'));
   }else if(label==='Board')fill(state.cards.find(row=>row.id===id)?.body);
  }catch(err){notice(err.message);}
 };

 async function choose(file){
  if(!file||busy)return;
  if(file.size>48000||!/\.(txt|md)$/i.test(file.name)){notice('Выберите TXT или MD до 48 КБ');return;}
  const request=++reading;
  try{
   const text=await file.text();
   if(request!==reading||!form.isConnected||busy)return;
   if(!text.trim()||text.includes('\0')){notice('В файле нет подходящего текста');return;}
   if(text.length>12000){notice('Максимум 12 000 знаков');return;}
   if(input.value.trim()&&input.value!==text&&!confirm('Заменить текущий текст содержимым файла?'))return;
   input.value=text;$('#fileLabel').textContent=file.name;store();notice('');
  }catch{notice('Не удалось прочитать файл');}
 }
 $('#file').onchange=e=>{void choose(e.target.files[0]);e.target.value='';};
 drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};
 drop.ondragleave=()=>drop.classList.remove('over');
 drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');if(e.dataTransfer.files.length)void choose(e.dataTransfer.files[0]);
  else fill(e.dataTransfer.getData('text/plain'));};
 form.onsubmit=async e=>{
  e.preventDefault();store();const mode=e.submitter?.value||'local';
  if(busy||(mode==='gateway'&&!confirm('Передать этот текст и вопрос настроенному провайдеру ИИ?')))return;
  busy=true;notice('Обрабатываем…');
  try{const r=await api({action:'assist',source:kind,body:draft,question,mode,confirm:mode==='gateway'});answer=r.answer;render();notice(Number.isInteger(r.remaining)?'Доступно запросов до 00:00 UTC · '+r.remaining:'');}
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
   if(!card)$('#sheet .sticky:last-child')?.scrollIntoView({block:'nearest',inline:'nearest'});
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
   case 'switch':
    $('#space').open=false;
    if(+id!==space){
     space=+id;day='';await reload();$('#canvas')?.scrollTo(0,0);
    }
    $('#space summary')?.focus();return;
   case 'rename':{
    const current=active();
    if(!current?.mine)return;
    edit('Переименовать календарь и доску',field('Название','title','text',current.title,72)+
     '<small>Новое название увидят все участники. Встречи и карточки сохранятся.</small>','Сохранить',
     f=>change({action:cmd,space:current.id,previous:current.title,title:f.title},'Название изменено'));
    $('#fields input').select();return;
   }
   case 'create':
    if($('#space'))$('#space').open=false;
    return edit('Новый календарь и доска',field('Название','title','text','',72),'Создать',f=>change({action:cmd,...f}));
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
