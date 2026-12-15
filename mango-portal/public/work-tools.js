import {operations,runFlow,compareJobs} from './work-core.js';
import {photoTools} from './photo.js';

const $=s=>document.querySelector(s),root=$('#tool');
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const message=(text,error=false)=>{
 $('#feedback').textContent=text;
 $('#feedback').classList.toggle('warning',error);
};
const fail=err=>message(err.message||'Операция не завершена',true);
function download(data,name){
 const link=document.createElement('a');
 link.download=name;
 link.href=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type:'text/plain;charset=utf-8'}));
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
async function api(path,data){
 const res=await fetch('/work/'+path,{cache:'no-store',method:data?'POST':'GET',
  signal:AbortSignal.timeout(36000),body:data?JSON.stringify(data):undefined,
  headers:data?{'Content-Type':'application/json','X-CSRF-Token':$('meta[name=csrf]').content}:{}});
 if(res.status===401)throw Error('Сеанс истёк. Сохраните текст в файл и войдите снова.');
 const result=await res.json();
 if(!res.ok)throw Error(result.error||'Проверьте подключение.');
 return result;
}
const upload=`<label class="file">Импорт TXT или MD<input id="import" type="file" accept=".txt,.md"></label>`;
function bindUpload(field,title){
 $('#import').onchange=async event=>{
  const file=event.target.files[0];
  if(!file)return;
  event.target.value='';
  try{
   if(!/\.(txt|md)$/i.test(file.name)||file.size>48000)throw Error('Выберите текстовый файл TXT или MD до 48 КБ.');
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
   if(!text.trim()||text.includes('\0')||text.length>field.maxLength)throw Error('Нужен текст до '+field.maxLength+' знаков.');
   if(field.value&&!confirm('Заменить текст содержимым файла?'))return;
   field.value=text;
   field.dispatchEvent(new Event('input',{bubbles:true}));
   if(title&&!title.value)title.value=file.name.replace(/\.\w+$/,'').slice(0,120);
   message('Файл прочитан.');
  }catch(err){fail(err);}
 };
}

async function knowledge(){
 root.innerHTML=`<section class="panel stack">
 <div class="line"><h2>Моя библиотека</h2><button id="create">+ Заметка</button></div>
 <div class="two"><label>Поиск<input id="find" type="search" placeholder="Название, текст или тег"></label>
 <label>Коллекция<select id="collection"></select></label></div>
 <div id="notes" class="stack"></div></section>
 <form class="panel stack" id="note">
 <h2>Новая заметка</h2>
 <label>Название<input name="title" required maxlength="120"></label>
 <div class="two"><label>Коллекция<input name="collection" list="folders" required maxlength="60" value="Личное"></label>
 <label>Теги через запятую<input name="tags" maxlength="180"></label></div><datalist id="folders"></datalist>
 <label>Текст или Markdown<textarea name="body" required maxlength="12000" rows="9"></textarea></label>
 ${upload}<div class="actions"><button class="primary" id="save">Сохранить</button>
 <button type="button" id="export">Скачать MD</button>
 <button type="button" id="remove" hidden>Удалить</button>
 <a id="chain" hidden>В Orchestrator →</a></div></form>`;
 const form=$('#note'),fields=form.elements;
 let notes=[],selected=null,dirty=false,busy=false;
 bindUpload(fields.body,fields.title);
 function display(){
  const filter=$('#find').value.toLowerCase().trim().split(/\s+/),folder=$('#collection').value;
  const rows=notes.filter(n=>(!folder||folder===n.collection)&&filter.every(x=>[n.title,n.tags,n.body].some(s=>s.toLowerCase().includes(x))));
  $('#notes').innerHTML=rows.map(n=>`<button data-note="${n.id}" aria-pressed="${selected?.id===n.id}">
   <b>${esc(n.title)}</b><small>${esc([n.collection,n.tags,new Date(n.updated).toLocaleDateString('ru')].filter(Boolean).join(' · '))}</small></button>`).join('')||
   `<p>${notes.length?'Нет совпадений.':'Создайте первую заметку или импортируйте файл.'}</p>`;
 }
 function choose(n,afterSave=false){
  if(!afterSave&&(busy||dirty&&!confirm('Отменить несохранённые изменения?')))return;
  form.reset();
  selected=n;
  for(const key of ['title','collection','tags','body'])if(n)fields[key].value=n[key];
  $('#note h2').textContent=n?'Редактирование':'Новая заметка';
  $('#remove').hidden=$('#chain').hidden=!n;
  if(n)$('#chain').href='/work/orchestrator?note='+n.id;
  if(!afterSave)fields.title.focus();
  display();
  dirty=false;
 }
 async function load(id){
  notes=await api('notes');
  const options=[...new Set(notes.map(x=>x.collection))].sort().map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
  $('#folders').innerHTML=options;
  $('#collection').innerHTML='<option value="">Все коллекции</option>'+options;
  $('#find').value='';
  display();
  if(id!==undefined)choose(notes.find(x=>x.id===id),true);
 }
 form.oninput=()=>{dirty=true;$('#chain').hidden=true;message('');};
 form.onsubmit=async event=>{
  event.preventDefault();
  if(busy)return;
  const removing=event.submitter?.id==='remove';
  if(removing&&!confirm('Удалить заметку без возможности восстановления?'))return;
  busy=true;
  const data=Object.fromEntries(new FormData(form));
  form.inert=true;
  try{
   const result=await api('do',{...data,id:selected?.id,revision:selected?.revision,action:removing?'removeNote':'saveNote'});
   dirty=false;
   message(removing?'Заметка удалена.':'Сохранено в библиотеке.');
   await load(result.id??null);
  }catch(err){fail(err);}finally{busy=form.inert=false;}
 };
 $('#remove').type='submit';$('#remove').formNoValidate=true;
 $('#notes').onclick=event=>{
  const button=event.target.closest('button');
  if(button)choose(notes.find(n=>n.id===Number(button.dataset.note)));
 };
 $('#find').oninput=$('#collection').onchange=display;
 $('#create').onclick=()=>choose();
 $('#export').onclick=()=>download(fields.body.value,'mango-note.md');
 await load();
}

async function orchestrator(){
 root.innerHTML=`<form id="flow" class="panel stack"><label>Исходный текст<textarea id="source" maxlength="12000" rows="6" required></textarea></label>
 <div class="line">${upload}<a href="/work/knowledge">Из базы знаний →</a></div>
 <label>Запрос или ключевые слова<input id="question" placeholder="Например, сроки и ответственные" maxlength="600"></label>
 <div class="line"><h2>Этапы обработки</h2><button id="add" type="button">+ Этап</button></div>
 <div id="steps" class="stack"></div>
 <p>Локальные этапы работают в браузере. Для вызова Mango AI нужен настроенный шлюз и отдельное подтверждение. Один запрос расходует одну попытку из квоты.</p>
 <div class="actions"><button class="primary" id="run">Запустить</button>
 <button type="button" id="reset">Сбросить этапы</button></div></form>
 <section id="progress" class="stack" aria-live="polite"></section>`;
 const source=$('#source'),form=$('#flow'),progress=$('#progress');
 const note=new URL(location.href).searchParams.get('note');
 const preset=['tidy','unique','summary'];
 let steps=preset.slice();
 function render(){
  progress.replaceChildren();
  $('#add').disabled=steps.length===6;
  $('#steps').innerHTML=steps.map((key,i)=>`<div class="step" data-index="${i}"><b>${i+1}</b>
   <select aria-label="Операция ${i+1}">${Object.entries(operations).map(([op,label])=>`<option value="${op}" ${op===key?'selected':''}>${label}</option>`).join('')}</select>
   <button type="button" aria-label="Выше" data-move="-1" ${i===0?'disabled':''}>↑</button>
   <button type="button" aria-label="Ниже" data-move="1" ${i===steps.length-1?'disabled':''}>↓</button>
   <button type="button" aria-label="Убрать этап" data-move="0" ${steps.length===1?'disabled':''}>×</button></div>`).join('');
 }
 $('#steps').onchange=event=>{steps[Number(event.target.parentElement.dataset.index)]=event.target.value;};
 $('#steps').onclick=event=>{
  const el=event.target.closest('button');
  if(!el)return;
  const i=Number(el.parentElement.dataset.index),move=Number(el.dataset.move);
  if(move)[steps[i+move],steps[i]]=[steps[i],steps[i+move]];
  else steps.splice(i,1);
  render();
 };
 $('#add').onclick=()=>{steps.push('list');render();};
 $('#reset').onclick=()=>{steps=preset.slice();render();};
 form.oninput=()=>{message('');progress.replaceChildren();};
 bindUpload(source);
 const askModel=async(body,question)=>{
  const dialog=document.createElement('dialog');
  dialog.innerHTML=`<form method="dialog" class="stack"><h2>Отправить в Mango AI?</h2><p>Шлюз получит этот запрос и текст. Будет списана одна попытка.</p>
  <pre>${esc(question)}\n\n${esc(body)}</pre><div class="actions"><button value="cancel" autofocus>Отмена</button>
  <button class="primary" value="yes">Отправить</button></div></form>`;
  document.body.append(dialog);
  await new Promise(resolve=>{dialog.onclose=resolve;dialog.showModal();});
  dialog.remove();
  if(dialog.returnValue!=='yes')throw Error('Отправка отменена. Цепочка остановлена.');
  const result=await api('do',{action:'assist',source:note?'Knowledge':'Text',body,question,mode:'gateway',confirm:true});
  return result.answer;
 };
 form.onsubmit=async event=>{
  event.preventDefault();
  if(form.inert)return;
  form.inert=true;
  progress.replaceChildren();message('Выполняем цепочку…');
  try{
   const result=await runFlow(steps,source.value,$('#question').value,askModel,(i,step,text)=>{
    progress.insertAdjacentHTML('beforeend',`<details class="panel" ${i===steps.length-1?'open':''}>
     <summary>${i+1}. ${operations[step]} · ${text.length} зн.</summary><pre>${esc(text)}</pre></details>`);
   });
   progress.insertAdjacentHTML('beforeend','<div class="actions"><button class="primary" id="saveResult">Скачать результат</button></div>');
   $('#saveResult').onclick=()=>download(result,'mango-result.md');
   message('Все этапы завершены.');
   progress.scrollIntoView({block:'nearest'});
  }catch(err){fail(err);}finally{form.inert=false;}
 };
 render();
 if(note){
  form.inert=true;
  try{
   const n=await api('notes?id='+encodeURIComponent(note));
   source.value=n.body;message('Заметка «'+n.title+'» загружена.');
  }finally{form.inert=false;}
 }
}

function career(){
 root.innerHTML=`<form id="resume" class="panel stack"><h2>Резюме</h2>
 <div class="two"><label>Имя и контакты<input id="person" maxlength="160"></label>
 <label>Желаемая должность<input id="role" maxlength="120"></label></div>
 <label>Навыки<input id="skills" maxlength="500" placeholder="Технологии, языки, инструменты"></label>
 <label>Опыт и достижения<textarea id="experience" maxlength="12000" rows="6"></textarea></label>
 <div class="line">${upload}<button type="button" id="resumeDownload">Скачать резюме</button></div>
 <h2>Подбор вакансий</h2>
 <label>Названия и требования<textarea id="jobs" required maxlength="30000" rows="6" placeholder="Название вакансии&#10;Требования&#10;---&#10;Следующая вакансия&#10;Требования"></textarea></label>
 <p>Разделите описания строкой из трёх дефисов. До 20 вакансий. Показана доля точных совпадений слов из требований с резюме. Синонимы и формы слов могут различаться.</p>
 <button class="primary">Сравнить вакансии</button></form><div id="matches" class="stack" aria-live="polite"></div>`;
 bindUpload($('#experience'));
 const cv=()=>['person','role','skills','experience'].map(k=>$('#'+k).value.trim()).filter(Boolean).join('\n\n');
 $('#resumeDownload').onclick=()=>cv()?download(cv(),'mango-cv.txt'):message('Заполните резюме.',true);
 $('#resume').oninput=()=>{$('#matches').replaceChildren();message('');};
 $('#resume').onsubmit=event=>{
  event.preventDefault();
  try{
   const jobs=compareJobs(cv(),$('#jobs').value);
   $('#matches').innerHTML=jobs.map(job=>`<article class="panel stack">
    <div class="line"><h2>${esc(job.title)}</h2><strong>${job.score===null?'Нет ключевых слов':job.score+'%'}</strong></div>
    <p>Совпадения · ${esc(job.matches.join(', ')||'нет')}</p><p>Нет в резюме · ${esc(job.missing.join(', ')||'—')}</p>
    <h3>Перед интервью</h3>
    <p>${job.matches.length?'Подготовьте пример с измеримым результатом по теме «'+esc(job.matches[0])+'».':'Какой проект лучше всего показывает ваш опыт для этой роли?'}</p>
    ${job.missing.length?`<p>Уточните у работодателя, какие задачи связаны с «${esc(job.missing[0])}» и какой уровень нужен на старте.</p>`:''}</article>`).join('');
   $('#matches').scrollIntoView({block:'start'});
  }catch(err){fail(err);}
 };
}
const page=location.pathname.split('/').at(-1);
if(page==='knowledge')knowledge().catch(fail);
else if(page==='orchestrator')orchestrator().catch(fail);
else if(page==='career')career();
else photoTools({root,page,message,download});
