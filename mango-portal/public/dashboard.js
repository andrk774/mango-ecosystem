// Shared by the identity console and the mounted Mango workspace.
(()=>{
 'use strict';
 const base=document.querySelector('meta[name="mango-admin-base"]')?.content||'/admin/mango-ecosystem/console/mango';
 const key='mango.admin.theme.v2',root=document.documentElement;
 const paths={
  sun:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  moon:'M20.5 14.2A9 9 0 0 1 9.8 3.5 9 9 0 1 0 20.5 14.2Z',
  reload:'M20 4v6h-6m6 0a8 8 0 1 0-.9 7',
  grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  alert:'M12 8v5m0 3v.2M10 4a2.3 2.3 0 0 1 4 0l8 14a2 2 0 0 1-2 3H4a2 2 0 0 1-2-3Z',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
  tune:'M3 6h5m4 0h9M3 17h10m4 0h4M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0m5 11a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  phone:'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM10 18h4',
  shield:'M12 2 3 6v6q1 6 9 10 8-4 9-10V6ZM8 12l3 3 5-6',
  users:'M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 21a8.8 7 0 0 1 17.6 0M18 5q5 3 0 6m1 3q3 1 3 5',
  arrow:'M5 12h14m-6-6 6 6-6 6'
 };
 const icon=k=>`<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
 const system=matchMedia('(prefers-color-scheme: dark)');
 let preference;
 try{preference=localStorage.getItem(key)}catch{}
 // Keycloak loads this script independently of the mounted portal document.
 if(!document.querySelector('meta[name="mango-admin-base"]')){
  const sheet=document.createElement('link'),script=document.createElement('script');
  sheet.rel='stylesheet';sheet.href=base+'/projects.css';script.src=base+'/projects.js';
  document.head.append(sheet,script);
 }
 function theme(){
  const value=['dark','light'].includes(preference)?preference:system.matches?'dark':'light';
  if(root.dataset.mangoTheme!==value)root.dataset.mangoTheme=value;
  for(const slot of document.querySelectorAll('[data-mango-switch]')){
   if(slot.closest('.pf-v5-c-masthead')&&!slot.parentNode.querySelector('mango-projects')){
    const picker=document.createElement('mango-projects');
    picker.setAttribute('compact','');picker.setAttribute('current','id');slot.before(picker);
   }
   if(!slot.childElementCount){
    slot.setAttribute('role','group');slot.setAttribute('aria-label','Оформление');
    for(const [mode,label] of [['light','Светлая тема'],['dark','Тёмная тема']]){
     const button=document.createElement('button');
     button.type='button';button.dataset.mode=mode;button.title=label;
     button.setAttribute('aria-label',label);button.innerHTML=icon(mode==='light'?'sun':'moon');
     button.onclick=()=>{preference=mode;try{localStorage.setItem(key,mode)}catch{}theme()};
     slot.append(button);
    }
   }
   for(const item of slot.children)item.setAttribute('aria-pressed',String(item.dataset.mode===value));
  }
 }
 system.addEventListener('change',theme);
 addEventListener('storage',event=>{if(event.key===key){preference=event.newValue;theme()}});
 const modules=[
  ['tune','Конфигурация','/admin/configuration'],['phone','Приложения Android','/admin/apps'],
  ['shield','Антивирус','/admin/antivirus'],['users','Пользователи','']
 ];
 const time=(s,date=false)=>new Date(s).toLocaleString('ru-RU',{hour:'2-digit',minute:'2-digit',...(date?{day:'numeric',month:'short'}:{second:'2-digit'})});
 function node(tag,cls,txt){
  const el=document.createElement(tag);el.className=cls;
  if(txt!=null)el.textContent=txt;
  return el;
 }
 const states=[['up','Работают'],['pending','Проверяются'],['down','Сбой']];
 const empty=text=>node('p','md-empty',text);
 function chart(rows){
  const graph=node('div','md-bars');
  const top=Math.max(...rows.map(c=>c.ms),1);
  for(const c of rows){
   const col=node('div','md-bar');
   col.innerHTML=`<svg class="md-vertical" width="42" height="108" viewBox="0 0 42 108" preserveAspectRatio="none" aria-hidden="true"><rect class="md-track" width="42" height="108" rx="7"/><rect fill="url(#md-bar-color)" y="${108-105*c.ms/top}" height="${105*c.ms/top}" width="42" rx="6"/></svg><svg class="md-horizontal" width="92" height="10" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect class="md-track" width="100" height="10" rx="5"/><rect fill="var(--md-chart)" width="${100*c.ms/top}" height="10" rx="5"/></svg>`;
   col.prepend(node('strong','',c.ms));col.append(node('span','',c.name));graph.append(col);
  }
  return graph;
 }
 function health(checks,valid){
  const group=node('div','md-health'),ring=node('div','md-ring');
  let start=0,healthy=0;
  const legend=node('div','md-legend');
  let arcs='';
  for(const [kind,label] of states){
   const count=checks.filter(c=>c.state===kind).length;
   if(kind==='up')healthy=count;
   const part=valid?count/checks.length*100:0;
   if(part)arcs+=`<circle class="md-${kind}" cx="64" cy="64" r="53" pathLength="100" stroke-dasharray="${part} 100" stroke-dashoffset="${-start}"/>`;
   start+=part;
   const row=node('div','md-'+kind,label);
   row.append(node('b','',valid?count:'—'));legend.append(row);
  }
  ring.innerHTML=`<svg viewBox="0 0 128 128" aria-hidden="true" fill="none" stroke-width="12"><circle cx="64" cy="64" r="53" stroke="var(--md-track)"/>${arcs}</svg>`;
  ring.append(node('b','',valid?(healthy<checks.length?Math.min(99,Math.round(100*healthy/checks.length)):100)+'%':'—'));
  group.append(ring,legend);return group;
 }
 // Only widget positions and visibility are saved in this browser. All report data stays in memory.
 function customize(panel){
  const pairs=[...panel.querySelectorAll('.md-pair')];
  const sections=pairs.flatMap(pair=>[...pair.children]);
  const defaults=sections.map((_,i)=>i),storage='mango.admin.widgets.v1';
  let order=[...defaults],hidden=new Set();
  try{
   const saved=JSON.parse(localStorage.getItem(storage));
   if(Array.isArray(saved?.order)&&saved.order.length===defaults.length&&defaults.every(i=>saved.order.includes(i))){
    order=saved.order;hidden=new Set(defaults.filter(i=>saved.hidden?.includes(i)));
   }
  }catch{}
  const list=panel.querySelector('.md-widget-list');
  let dragged=null;
  function arrange(){
   const visible=order.filter(i=>!hidden.has(i));
   const display=[...visible,...order.filter(i=>hidden.has(i))];
   for(const [slot,i] of display.entries()){
    const card=sections[i];
    card.hidden=hidden.has(i);
    pairs[Math.floor(slot/2)].append(card);
   }
   pairs.forEach((pair,i)=>{
    pair.hidden=visible.length<=i*2;
    pair.classList.toggle('md-single',visible.length===i*2+1);
   });
  }
  function save(){
   arrange();
   try{localStorage.setItem(storage,JSON.stringify({order,hidden:[...hidden]}))}catch{}
  }
  function move(from,to){
   if(from===to||from<0||to<0||to>=order.length)return;
   const [index]=order.splice(from,1);order.splice(to,0,index);
   save();controls();list.children[to].querySelector('input').focus();
  }
  function controls(){
   list.replaceChildren();
   for(const [slot,i] of order.entries()){
    const row=node('div','md-widget-row'),label=node('label',''),check=node('input','');
    const title=sections[i].querySelector('h2').firstChild.textContent.trim();
    check.type='checkbox';check.checked=!hidden.has(i);
    check.onchange=()=>{if(check.checked)hidden.delete(i);else hidden.add(i);save()};
    label.append(check,document.createTextNode(title));row.append(label);
    for(const delta of [-1,1]){
     const b=node('button','',delta<0?'↑':'↓');b.type='button';
     b.setAttribute('aria-label',(delta<0?'Выше · ':'Ниже · ')+title);
     b.disabled=slot+delta<0||slot+delta>=order.length;
     b.onclick=()=>move(slot,slot+delta);row.append(b);
    }
    row.draggable=true;
    row.ondragstart=e=>{dragged=slot;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',title)};
    row.ondragend=()=>{dragged=null};
    row.ondragover=e=>{if(dragged!==null)e.preventDefault()};
    row.ondrop=e=>{if(dragged!==null){e.preventDefault();move(dragged,slot);dragged=null}};
    list.append(row);
   }
  }
  panel.querySelector('.md-defaults').onclick=()=>{order=[...defaults];hidden.clear();save();controls()};
  arrange();controls();
 }
 function exportSheet(rows){
  // Excel XML Spreadsheet 2003. Use typed string cells even for names starting with "=".
  const xml=s=>String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const content=rows.map(row=>'<Row>'+row.map(v=>'<Cell><Data ss:Type="'+(typeof v==='number'?'Number':'String')+'">'+xml(v)+'</Data></Cell>').join('')+'</Row>').join('');
  const book='<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>'+
   '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="Мониторинг"><Table>'+
   '<Column ss:Width="220"/><Column ss:Width="145"/><Column ss:Width="105"/><Column ss:Width="175"/>'+content+'</Table></Worksheet></Workbook>';
  const a=node('a','');
  a.href=URL.createObjectURL(new Blob([book],{type:'application/xml;charset=utf-8'}));
  a.download='Mango-'+new Date().toISOString().slice(0,10)+'.xml';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
 }
 function monitoring(panel,checks,stamp){
  const el=selector=>panel.querySelector(selector);
  const issues=checks.filter(c=>c.state!=='up');
  el('.md-counter').textContent=checks.length?String(issues.length):'—';
  const labels={up:'Работает',pending:'Проверяется',down:'Сбой'};
  const search=el('.md-search'),all=el('.md-show-all'),list=el('.md-incidents');
  function filter(){
   const q=search.value.trim().toLocaleLowerCase('ru');
   list.replaceChildren();
   for(const c of (all.checked||q?checks:issues)){
    if(!c.name.toLocaleLowerCase('ru').includes(q))continue;
    const row=node('li','md-'+c.state);
    row.append(node('span','',c.name),node('b','',labels[c.state]),node('span','',c.ms==null?'—':c.ms+' мс'));
    list.append(row);
   }
   if(!list.children.length)list.append(node('li','',!checks.length?'Нет свежих данных':q?'Совпадений нет':'Все компоненты работают'));
  }
  search.oninput=all.onchange=filter;filter();
  const rows=[['Компонент','Состояние','Отклик, мс','Время проверки, UTC'],
   ...checks.map(c=>[c.name,labels[c.state],c.ms??'',stamp||''])];
  const excel=el('.md-excel'),print=el('.md-print');
  excel.disabled=print.disabled=!checks.length;
  excel.onclick=()=>{if(checks.length)exportSheet(rows)};
  print.onclick=()=>{
   if(!checks.length)return;
   const paper=node('section','md-paper'),table=node('table','');
   paper.append(node('h1','','Mango ID · Мониторинг'),table);
   for(const [i,row] of rows.entries()){
    const line=table.insertRow();
    for(const cell of row)line.append(node(i?'td':'th','',cell));
   }
   document.body.append(paper);
   try{window.print()}finally{paper.remove()}
  };
 }
 function render(panel,data){
  const {checks,events,checkedAt}=data;
  monitoring(panel,checks,checkedAt);
  const valid=checks.length>0;
  const timed=checks.filter(c=>c.ms!=null);
  const counts=[checks.length,checks.filter(c=>c.state==='up').length,checks.filter(c=>c.state==='down').length,
   timed.length?Math.round(timed.reduce((n,x)=>n+x.ms,0)/timed.length)+' мс':'—'];
  panel.querySelectorAll('.md-value').forEach((el,i)=>el.textContent=valid?counts[i]:'—');
  panel.querySelector('.md-latency').replaceChildren(timed.length?chart(timed):empty(valid?'Нет замеров времени ответа':'Нет свежих данных'));
  panel.querySelector('.md-status').replaceChildren(health(checks,valid));
  const list=panel.querySelector('.md-events');
  list.replaceChildren();
  for(const x of events){
   const row=node('div','md-event');
   row.append(node('strong','',x.name),node('span','',x.event),node('time','',time(x.at,true)));list.append(row);
  }
  if(!events.length)list.append(empty(checkedAt?'Событий пока нет':'Нет данных о событиях'));
  return (valid?'Обновлено в ':'Нет свежих данных'+(checkedAt?' · проверка в ':''))+(checkedAt?time(checkedAt):'');
 }
 let current,timer,request;
 function unmount(){
  clearTimeout(timer);request?.abort();current=null;
 }
 function mount(){
  const panel=document.querySelector('[data-mango-overview]');
  if(!panel||panel===current)return;
  unmount();current=panel;
  // Only constant templates are inserted as markup. The snapshot is rendered as text and numbers.
  panel.innerHTML=`<svg class="md-defs" width="0" height="0" aria-hidden="true"><defs><linearGradient id="md-bar-color" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--md-chart)"/><stop offset="1" stop-color="var(--md-fade)"/></linearGradient></defs></svg>
  <div class="md-banner"><div><span class="md-label">MANGO ID</span><h1>Обзор экосистемы</h1><span class="md-report" role="status"></span><a class="md-signin" hidden>Открыть мониторинг ${icon('arrow')}</a></div>
   <button class="md-refresh" type="button">${icon('reload')} Обновить</button>
   <svg class="md-wave" viewBox="0 0 620 180" aria-hidden="true" fill="none">${Array.from({length:28},(_,i)=>`<path d="M0 ${190-i} C190 ${230-i*6} 165 ${-12+i*6} 340 ${93+i*3} S535 ${-65+4*i} 640 ${-20+i*7}" stroke="currentColor" stroke-width="1.3"/>`).join('')}</svg>
  </div>
  <div class="md-toolbar">
   <button type="button" aria-expanded="false" data-drawer="alerts">Уведомления <b class="md-counter">—</b></button>
   <button type="button" aria-expanded="false" data-drawer="layout">${icon('tune')} Виджеты</button>
   <button type="button" aria-expanded="false" data-drawer="export">Отчёт ↓</button>
  </div>
  <section hidden class="md-card md-drawer" data-view="alerts"><h2>Мониторинг сервисов</h2>
   <div class="md-filters"><input class="md-search" type="search" placeholder="Найти сервис" aria-label="Найти сервис">
   <label><input type="checkbox" class="md-show-all"> Все компоненты</label></div><ul class="md-incidents"></ul></section>
  <section hidden class="md-card md-drawer" data-view="layout"><h2>Настройка виджетов</h2>
   <p>Перетащите строку или используйте стрелки. Расположение сохранится в этом браузере.</p>
   <div class="md-widget-list"></div><button type="button" class="md-defaults">Восстановить вид</button></section>
  <section hidden class="md-card md-drawer" data-view="export"><h2>Отчёт по всем компонентам</h2>
   <div class="md-filters"><button class="md-excel" type="button" disabled>Скачать для Excel · XML</button><button class="md-print" type="button" disabled>Печать / PDF</button></div>
  </section>
  <div class="md-metrics">${[['grid','Компоненты'],['pulse','Работают'],['alert','Сбои'],['time','Средний отклик']].map(([k,t])=>`<div class="md-card md-metric"><span class="md-icon">${icon(k)}</span><div><span>${t}</span><strong class="md-value">—</strong></div></div>`).join('')}</div>
  <div class="md-pair">
   <section class="md-card"><h2>Время ответа <small>мс</small></h2><div class="md-latency"></div></section>
   <section class="md-card"><h2>Состояние компонентов</h2><div class="md-status"></div></section>
  </div>
  <div class="md-pair">
   <section class="md-card"><div class="md-title"><h2>Последние события</h2><a class="md-monitor">Мониторинг ${icon('arrow')}</a></div><div class="md-events"></div></section>
   <section class="md-card"><h2>Быстрый доступ</h2><div class="md-links"></div></section>
  </div>`;
  const get=css=>panel.querySelector(css);
  customize(panel);
  const tools=[...panel.querySelectorAll('[data-drawer]')];
  for(const tool of tools)tool.onclick=()=>{
   const open=tool.getAttribute('aria-expanded')!=='true';
   for(const el of tools){
    const visible=open&&el===tool;
    el.setAttribute('aria-expanded',String(visible));
    get('[data-view="'+el.dataset.drawer+'"]').hidden=!visible;
   }
  };
  get('.md-monitor').href=base+'/ops';get('.md-signin').href=base+'/';
  for(const [k,title,path] of modules){
   const a=node('a','');a.href=path?base+path:'/admin/mango-ecosystem/console/#/mango-ecosystem/users';
   a.innerHTML=icon(k)+`<span>${title}</span>`+icon('arrow');get('.md-links').append(a);
  }
  const button=get('.md-refresh'),report=get('.md-report');
  async function refresh(){
   if(current!==panel||!panel.isConnected)return;
   clearTimeout(timer);
   const controller=request=new AbortController();
   const timeout=setTimeout(()=>controller.abort(),8500);
   button.disabled=true;report.textContent='Обновляем данные…';get('.md-signin').hidden=true;
   let repeat=true;
   try{
    const result=await fetch(base+'/ops/dashboard',{cache:'no-store',redirect:'error',signal:controller.signal});
    if(result.status===401||result.status===403){
     repeat=false;render(panel,{checks:[],events:[]});
     get('.md-signin').hidden=result.status!==401;
     report.textContent=result.status===401?'Для просмотра данных войдите в консоль мониторинга.':'Доступ к мониторингу ограничен.';
    }else{
     if(!result.ok)throw new Error();
     report.textContent=render(panel,await result.json());
    }
   }catch{
    render(panel,{checks:[],events:[]});report.textContent='Мониторинг недоступен. Повторите обновление.';
   }finally{
    clearTimeout(timeout);button.disabled=false;
    if(repeat&&current===panel&&panel.isConnected)timer=setTimeout(refresh,60000);
   }
  }
  button.onclick=refresh;refresh();
 }
 window.mangoDashboard={theme,mount,unmount};
 const brand=document.querySelector('.console-brand');
 if(brand){
  const fold=node('button','md-fold');
  fold.type='button';fold.innerHTML=icon('arrow');
  const bar=node('div','md-brand-row');
  brand.replaceWith(bar);bar.append(brand,fold);
  const compact=on=>{
   document.body.classList.toggle('md-narrow',on);
   fold.title=on?'Раскрыть меню':'Свернуть меню';
   fold.setAttribute('aria-label',fold.title);
   fold.setAttribute('aria-expanded',String(!on));
  };
  let initial=matchMedia('(max-width:1060px)').matches;
  try{initial=(localStorage.getItem('mango.admin.compact')??String(initial))==='true'}catch{}
  compact(initial);
  fold.onclick=()=>{
   const value=!document.body.classList.contains('md-narrow');
   compact(value);
   try{localStorage.setItem('mango.admin.compact',String(value))}catch{}
  };
 }
 theme();mount();
})();
