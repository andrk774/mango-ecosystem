const adminURL=path=>(document.querySelector('meta[name=mango-admin-base]')?.content||'')+path;
const form=document.querySelector('#upload-form'),choice=document.querySelector('#app-choice'),toggle=document.querySelector('#catalog-enabled'),list=document.querySelector('#admin-app-list'),status=document.querySelector('#upload-status'),progress=document.querySelector('#upload-progress'),cancel=document.querySelector('#cancel-upload');
const csrf=document.querySelector('meta[name="csrf-token"]').content;let catalog,xhr;
function appendManifestReview(info,app){
 if(!app.android)return;
 const details=document.createElement('details'),summary=document.createElement('summary'),inventory=document.createElement('p');
 summary.textContent='Разрешения и изменения APK';
 inventory.textContent=`Android SDK: минимум ${app.android.minSdk}, целевой ${app.android.targetSdk??'неизвестен'}. Разрешений: ${app.android.permissions?.length??'неизвестно'}.`;
 details.append(summary,inventory);
 const changes=app.manifestChanges;
 const line=text=>{const p=document.createElement('p');p.textContent=text;details.append(p)};
 if(!changes?.baselineAvailable)line('Предыдущий манифест не сохранён: сравнение появится после следующего обновления.');
 else{
  for(const [key,value] of Object.entries(changes.fields||{}))line(`${key}: ${value.before} → ${value.after}`);
  for(const [name,label] of [['permissions','Разрешения'],['deepLinks','Ссылки запуска']]){
   const diff=changes[name];
   if(!diff){line(`${label}: в предыдущем выпуске данные не сохранены.`);continue}
   const format=value=>typeof value==='string'?value:JSON.stringify(value);
   if(!diff.added.length&&!diff.removed.length)line(`${label}: без изменений.`);
   for(const value of diff.added)line(`${label} · добавлено: ${format(value)}`);
   for(const value of diff.removed)line(`${label} · удалено: ${format(value)}`);
  }
 }
 info.append(details);
}
async function request(path,data){const r=await fetch(adminURL(path),{method:data?'POST':'GET',headers:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:data?JSON.stringify(data):undefined});const result=await r.json();if(!r.ok)throw Error(result.error||'Не удалось выполнить запрос.');return result}
function renderCatalog(apps){
 const cards=document.createElement('section');
 cards.className='mp-catalog';cards.setAttribute('aria-label','Каталог приложений');
 for(const app of apps){
  const card=document.createElement('button'),icon=document.createElement('span'),title=document.createElement('strong'),info=document.createElement('small');
  card.type='button';icon.textContent=app.title.slice(0,1);title.textContent=app.title;
  info.textContent=app.version+' · '+(app.published?'Опубликовано':'Черновик');
  card.append(icon,title,info);card.onclick=()=>{choice.value=app.id;fill();form.scrollIntoView({block:'start'})};
  cards.append(card);
 }
 document.querySelector('.mp-catalog')?.remove();
 if(apps.length)document.querySelector('.store-lead')?.after(cards);
}
async function load(){catalog=await request('/api/apps/admin');renderCatalog(catalog.apps);toggle.checked=catalog.enabled;toggle.disabled=false;choice.replaceChildren(new Option('Новое приложение',''));list.replaceChildren();for(const app of catalog.apps){choice.add(new Option(app.title,app.id));const row=document.createElement('div');row.className='store-release';const info=document.createElement('div'),b=document.createElement('b'),p=document.createElement('p'),hash=document.createElement('small'),edit=document.createElement('button'),remove=document.createElement('button');b.textContent=app.title;p.textContent=`${app.version} · ${(app.size/1048576).toFixed(1)} МБ · ${app.published?'Опубликовано':'Черновик'}`;hash.textContent=(app.android?`${app.android.packageName} · код ${app.android.versionCode} · ${app.android.channel==='debug'?'Тестовый':'Релизный'} канал · `:'')+'SHA-256: '+app.sha256;info.append(b,p,hash);appendManifestReview(info,app);edit.textContent='Обновить';edit.onclick=()=>{choice.value=app.id;fill();form.scrollIntoView({behavior:'smooth'})};remove.textContent='Удалить';remove.className='store-danger';remove.onclick=async()=>{if(!confirm('Удалить '+app.title+' из каталога и отключить связанное обновление?'))return;try{await request('/api/apps/admin/delete',{id:app.id});await load()}catch(e){status.textContent=e.message}};row.append(info,edit,remove);list.append(row)}for(const [channel,release] of Object.entries(catalog.updates||{})){const summary=document.createElement('p');summary.textContent=`Обновление SocialNet · ${channel==='debug'?'тестовый':'релизный'} канал: ${release.version} (${release.android.versionCode})`;list.prepend(summary)}if(!catalog.apps.length)list.textContent='Пока нет выпусков. Загрузите первый APK.'}
function fill(){const app=catalog.apps.find(a=>a.id===choice.value);for(const k of ['id','title','version','description'])form.elements[k].value=app?.[k]||'';form.elements.published.checked=app?.published??true;form.elements.id.readOnly=!!app}
choice.onchange=fill;
toggle.onchange=async()=>{toggle.disabled=true;const s=document.querySelector('#visibility-status');try{await request('/api/apps/admin/settings',{enabled:toggle.checked});s.textContent=toggle.checked?'Каталог виден на главной.':'Каталог скрыт с главной.'}catch(e){toggle.checked=!toggle.checked;s.textContent=e.message}finally{toggle.disabled=false}};
cancel.onclick=()=>xhr?.abort();
form.onsubmit=event=>{event.preventDefault();if(xhr)return;const file=form.elements.apk.files[0];if(!file||!file.name.toLowerCase().endsWith('.apk')||!file.size){status.textContent='Выберите APK.';return}const metadata={};for(const key of ['id','title','version','description'])metadata[key]=form.elements[key].value;metadata.published=form.elements.published.checked;xhr=new XMLHttpRequest();xhr.open('POST',adminURL('/api/apps/admin/upload'));xhr.setRequestHeader('Content-Type','application/vnd.android.package-archive');xhr.setRequestHeader('X-CSRF-Token',csrf);xhr.setRequestHeader('X-App-Metadata',encodeURIComponent(JSON.stringify(metadata)));xhr.timeout=600000;form.querySelector('[type=submit]').disabled=true;progress.hidden=false;progress.value=0;cancel.hidden=false;status.textContent='Загружаем APK…';xhr.upload.onprogress=e=>{if(e.lengthComputable){progress.value=e.loaded/e.total*100;status.textContent=progress.value>=100?'Проверяем файл и сохраняем выпуск…':`Загрузка ${Math.floor(progress.value)}%`}};xhr.onload=async()=>{try{const data=JSON.parse(xhr.responseText);if(xhr.status>=400)throw Error(data.error);status.textContent='Выпуск сохранён. '+(data.published?(data.android?.packageName==='com.socialnet.mobile'?'Обновление SocialNet опубликовано и доступно в приложении.':'Приложение опубликовано.'):'Черновик сохранён. Действующее обновление не изменилось.');form.elements.apk.value='';await load()}catch(e){status.textContent=e.message||'Ошибка загрузки'}};xhr.onerror=()=>status.textContent='Ошибка сети. Повторите загрузку.';xhr.ontimeout=()=>status.textContent='Время загрузки истекло. Повторите попытку.';xhr.onabort=()=>status.textContent='Загрузка отменена.';xhr.onloadend=()=>{xhr=null;cancel.hidden=true;form.querySelector('[type=submit]').disabled=false};xhr.send(file)};
load().catch(e=>{list.textContent=e.message;status.textContent=e.message});
