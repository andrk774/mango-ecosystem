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
 function render(panel,data){
  const {checks,events,checkedAt}=data;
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
