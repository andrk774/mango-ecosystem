(()=>{
const base='/admin/mango-ecosystem/console/mango';
const favicon=document.querySelector('link[rel~="icon"]');
if(favicon){const url=new URL(favicon.href);url.searchParams.set('v','mango-id-20261203');favicon.href=url.href;}
const links=[['Обзор экосистемы','/', '◎'],['Конфигурация','/admin/configuration','☷'],['Приложения Android','/admin/apps','▣'],['Мониторинг','/ops','⌁'],['Антивирус','/admin/antivirus','◇']];
// The two surfaces share a same-origin theme. If the portal is offline, keep native navigation.
const theme=document.createElement('link');
theme.rel='stylesheet';theme.href=base+'/dashboard.css?v=2';
const dashboard=document.createElement('script');
dashboard.src=base+'/dashboard.js?v=2';
dashboard.onload=()=>schedule();
document.head.append(theme,dashboard);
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
 const toolbar=document.querySelector('.pf-v5-c-masthead .pf-v5-c-toolbar__content-section')||document.querySelector('.pf-v5-c-masthead');
 if(toolbar&&!toolbar.querySelector('[data-mango-switch]')){
  const slot=document.createElement('span');slot.dataset.mangoSwitch='';toolbar.prepend(slot);
 }
 window.mangoDashboard?.theme();
 if(sidebar&&!sidebar.querySelector('.mango-ecosystem-nav')){
  const nav=document.createElement('nav');nav.className='mango-ecosystem-nav';nav.setAttribute('aria-label','Mango Ecosystem');
  const label=document.createElement('p');label.textContent='ЭКОСИСТЕМА';nav.append(label);
  for(const [title,path,symbol] of links){const a=document.createElement('a'),i=document.createElement('span');a.href=base+path;i.textContent=symbol;i.setAttribute('aria-hidden','true');a.append(i,document.createTextNode(title));nav.append(a)}
  sidebar.prepend(nav);
 }
 const main=document.querySelector('.pf-v5-c-page__main');
 const home=!location.hash||/^#\/?mango-ecosystem\/?$/.test(location.hash);
 const old=document.querySelector('.mango-welcome');
 if(!home){window.mangoDashboard?.unmount();old?.remove();document.querySelectorAll('[data-mango-dashboard]').forEach(x=>x.removeAttribute('data-mango-dashboard'));return;}
 const welcomeIcon=document.querySelector('.keycloak__dashboard_icon');
 if(main&&welcomeIcon&&!old){
  const parent=welcomeIcon.closest('.pf-v5-c-page__main-section');if(parent)parent.dataset.mangoDashboard='true';
  const section=document.createElement('section');section.className='mango-welcome';
  section.dataset.mangoOverview='';
  section.innerHTML=`<h1>Обзор экосистемы</h1><p>Открыть <a href="${base}/">центр управления</a></p>`;
  main.prepend(section);
 }
 window.mangoDashboard?.mount();
}
function schedule(){if(!pending){pending=true;requestAnimationFrame(enhance)}}
new MutationObserver(schedule).observe(document.body,{childList:true,characterData:true,subtree:true});
addEventListener('hashchange',schedule);schedule();

})();
