const base='/admin/mango-ecosystem/console/mango';
const favicon=document.querySelector('link[rel~="icon"]');
if(favicon){const url=new URL(favicon.href);url.searchParams.set('v','mango-id-20261203');favicon.href=url.href;}
const links=[['Обзор экосистемы','/', '◎'],['Конфигурация','/admin/configuration','☷'],['Приложения Android','/admin/apps','▣'],['Мониторинг','/ops','⌁']];
let pending=false;
const navigationLabels=new Map([
 ['Текущий realm','Экосистема Mango'],
 ['Роли realm','Роли пользователей'],
 ['Области применения клиента','Разрешения приложений']
]);
function localizeNavigation(sidebar){
 if(!sidebar)return;
 const walker=document.createTreeWalker(sidebar,NodeFilter.SHOW_TEXT);
 for(let node=walker.nextNode();node;node=walker.nextNode()){
  const replacement=navigationLabels.get(node.textContent.trim());
  if(replacement)node.textContent=node.textContent.replace(node.textContent.trim(),replacement);
 }
}
function enhance(){
 pending=false;
 const sidebar=document.querySelector('.pf-v5-c-page__sidebar-body');
 localizeNavigation(sidebar);
 if(sidebar&&!sidebar.querySelector('.mango-ecosystem-nav')){
  const nav=document.createElement('nav');nav.className='mango-ecosystem-nav';nav.setAttribute('aria-label','Mango Ecosystem');
  const label=document.createElement('p');label.textContent='ЭКОСИСТЕМА';nav.append(label);
  for(const [title,path,symbol] of links){const a=document.createElement('a'),i=document.createElement('span');a.href=base+path;i.textContent=symbol;i.setAttribute('aria-hidden','true');a.append(i,document.createTextNode(title));nav.append(a)}
  sidebar.prepend(nav);
 }
 const main=document.querySelector('.pf-v5-c-page__main');
 const home=!location.hash||/^#\/?mango-ecosystem\/?$/.test(location.hash);
 const old=document.querySelector('.mango-welcome');
 if(!home){old?.remove();document.querySelectorAll('[data-mango-dashboard]').forEach(x=>x.removeAttribute('data-mango-dashboard'));return;}
 const welcomeIcon=document.querySelector('.keycloak__dashboard_icon');
 if(main&&welcomeIcon&&!old){
  const parent=welcomeIcon.closest('.pf-v5-c-page__main-section');if(parent)parent.dataset.mangoDashboard='true';
  const section=document.createElement('section');section.className='mango-welcome';
  section.innerHTML=`<div class="mango-welcome-hero"><div><p class="mango-overline">MANGO · CONTROL CENTER</p><h1>Всё под контролем.</h1><p>Люди, приложения и сервисы.<br>Единое пространство управления Mango.</p></div><span class="mango-hero-mark" aria-hidden="true">🥭</span></div><h2>С чего начнём?</h2><div class="mango-quick-grid">${[
    ['Конфигурация','Настройки сервисов и подключение Android-лаборатории.',base+'/admin/configuration','☷'],
    ['Приложения Android','Загрузка APK, управление версиями и каталогом.',base+'/admin/apps','▣'],
    ['Мониторинг','Состояние сервисов и журнал проверок.',base+'/ops','⌁']
   ].map(([t,d,h,i])=>`<a href="${h}" class="mango-quick-card"><span class="mango-quick-icon" aria-hidden="true">${i}</span><h3>${t}</h3><p>${d}</p><b>Открыть раздел</b></a>`).join('')}</div><div class="mango-access-note"><div><h2>Пользователи и доступ</h2><p>Профили, роли и активные сеансы находятся в разделе управления Mango ID.</p></div><a href="#/mango-ecosystem/users">Пользователи</a></div>`;
  main.prepend(section);
 }
}
function schedule(){if(!pending){pending=true;requestAnimationFrame(enhance)}}
new MutationObserver(schedule).observe(document.body,{childList:true,characterData:true,subtree:true});
addEventListener('hashchange',schedule);schedule();
