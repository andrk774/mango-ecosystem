const adminURL=path=>(document.querySelector('meta[name=mango-admin-base]')?.content||'')+path;
const $=s=>document.querySelector(s), csrf=$('meta[name=csrf-token]').content;
let serial='',status=null,selectedJob='',shownScreen='',busy=false,uploading=false;
const labels={screen:'Экран',info:'Устройство',logs:'Logcat',apps:'Приложения',install:'Установка APK',launch:'Запуск',key:'Кнопка',tap:'Касание',swipe:'Прокрутка'};
const stages={queued:'в очереди',running:'выполняется',done:'готово',error:'ошибка'};
async function api(path,body){const response=await fetch(adminURL('/lab/api/'+path),{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-CSRF-Token':csrf}:{},body:body?JSON.stringify(body):undefined});const data=await response.json();if(!response.ok)throw Error(data.error||'Ошибка запроса');return data;}
function notice(text){$('#notice').textContent=text;}
function save(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function command(action,extra={}){if(!serial)return;try{const {id}=await api('jobs',{serial,action,...extra});if(action!=='screen')selectedJob=id;notice('');await refresh();return id;}catch(e){notice(e.message);}}
function viewResult(job){selectedJob=job.id;$('#output').textContent=[labels[job.action],new Date(job.created).toLocaleString(),stages[job.status],job.error,job.result?.text].filter(Boolean).join('\n');}
function render(){
  const online=status.online;$('#connection').textContent=online?'● Агент подключён':'○ Агент недоступен';$('#connection').className=online?'online':'offline';
  const devices=status.agent?.devices||[];
  if(!devices.some(d=>d.serial===serial&&d.state==='device')){serial=devices.find(d=>d.state==='device')?.serial||'';shownScreen='';$('#screen').hidden=true;}
  const list=$('#devices');list.replaceChildren();
  if(!devices.length){const p=document.createElement('p');p.textContent=online?'Нет устройств. Проверьте USB и разрешение отладки.':'Запустите агент на компьютере с телефоном.';list.append(p);}
  for(const d of devices){const b=document.createElement('button');b.className='device'+(d.serial===serial?' selected':'');b.disabled=!online||d.state!=='device';b.textContent=d.model;const small=document.createElement('small');small.textContent=d.serial+' · '+({device:'подключён',unauthorized:'разрешите отладку на телефоне',offline:'нет связи'}[d.state]);b.append(small);b.onclick=()=>{serial=d.serial;shownScreen='';$('#screen').hidden=true;render();command('screen');};list.append(b);}
  $('#device-title').textContent=devices.find(d=>d.serial===serial)?.model||'Экран устройства';
  document.querySelectorAll('[data-action],[data-key],#capture,#launch,#install').forEach(b=>b.disabled=!online||!serial||uploading);
  $('#screen-empty').hidden=!$('#screen').hidden;$('#screen-empty').textContent=serial?'Нажмите «Обновить экран»':'Выберите подключённое устройство';
  const screen=status.jobs.find(j=>j.serial===serial&&j.action==='screen'&&j.status==='done');
  if(screen&&screen.id!==shownScreen&&Date.now()-screen.finished<60000){shownScreen=screen.id;$('#screen').src=adminURL('/lab/api/screen?serial='+encodeURIComponent(serial)+'&v='+screen.id);$('#screen-time').textContent='Снимок: '+new Date(screen.finished).toLocaleTimeString();}
  if(!online||!screen||Date.now()-screen.finished>=60000){$('#screen').hidden=true;$('#screen-empty').hidden=false;$('#screen-time').textContent='Нет свежего снимка экрана';}
  $('#jobs').replaceChildren();for(const j of status.jobs){const b=document.createElement('button');b.textContent=(labels[j.action]||j.action)+' · '+stages[j.status];b.onclick=()=>viewResult(j);$('#jobs').append(b);}
  const job=status.jobs.find(j=>j.id===selectedJob);if(job)viewResult(job);
}
async function refresh(){if(busy)return;busy=true;try{status=await api('status');render();}catch(e){notice(e.message);$('#connection').textContent='Нет связи с сервером';}finally{busy=false;}}
$('#screen').onload=()=>{$('#screen').hidden=false;$('#screen-empty').hidden=true;};$('#screen').onerror=()=>{$('#screen').hidden=true;$('#screen-empty').hidden=false;};
$('#capture').onclick=()=>command('screen');document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>command(b.dataset.action));document.querySelectorAll('[data-key]').forEach(b=>b.onclick=async()=>{await command('key',{key:Number(b.dataset.key)});});
$('#launch').onclick=()=>command('launch',{package:$('#package').value.trim()});
let point=null;const coords=e=>{const r=$('#screen').getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};};
$('#screen').onpointerdown=e=>{if(!status?.online)return;point=coords(e);$('#screen').setPointerCapture(e.pointerId);};
$('#screen').onpointerup=e=>{if(!point)return;const end=coords(e),start=point;point=null;if(Math.hypot(end.x-start.x,end.y-start.y)>.025)command('swipe',{...start,x2:end.x,y2:end.y});else command('tap',end);};$('#screen').onpointercancel=()=>{point=null;};
$('#install').onclick=async()=>{
  const file=$('#apk').files[0];if(!file||!file.name.toLowerCase().endsWith('.apk'))return notice('Выберите APK');
  if(file.size>150*1024*1024)return notice('Максимум 150 МБ');
  if(!confirm('Установить '+file.name+' на '+serial+'? Существующая версия приложения может быть обновлена.'))return;
  const target=serial;uploading=true;render();const progress=$('#upload');progress.hidden=false;progress.value=0;
  try{
    const meta=await new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('POST',adminURL('/lab/api/apk'));xhr.timeout=170000;xhr.setRequestHeader('X-CSRF-Token',csrf);xhr.setRequestHeader('Content-Type','application/octet-stream');xhr.upload.onprogress=e=>{if(e.lengthComputable)progress.value=e.loaded/e.total*100;};xhr.onload=()=>{try{const d=JSON.parse(xhr.responseText);if(xhr.status!==201)throw Error(d.error||'Загрузка не удалась');resolve(d);}catch(e){reject(e);}};xhr.onerror=()=>reject(Error('Ошибка сети при загрузке APK'));xhr.ontimeout=()=>reject(Error('Время загрузки APK истекло'));xhr.send(file);});
    const {id}=await api('jobs',{serial:target,action:'install',apk:meta.id});selectedJob=id;notice('APK передан. Ожидаем результат установки на телефон.');
  }catch(e){notice(e.message);}finally{uploading=false;progress.hidden=true;await refresh();}
};
const checks=['Вход с Mango ID','Доставка push в фоне','Звонок и звук','Работа без Google-сервисов'];let manual={};
function checklist(){const project=$('#project').value;$('#checklist').replaceChildren();for(const check of checks){const label=document.createElement('label');label.className='check';label.textContent=check;const select=document.createElement('select');for(const [value,text] of [['not_tested','Не проверено'],['passed','Пройдено'],['failed','Ошибка']]){const o=document.createElement('option');o.value=value;o.textContent=text;select.append(o);}select.value=manual[project]?.[check]||'not_tested';select.onchange=()=>{manual[project]??={};manual[project][check]=select.value;};label.append(select);$('#checklist').append(label);}}
$('#project').onchange=checklist;checklist();$('#report').onclick=()=>save('mango-android-checks.json',JSON.stringify({generatedAt:new Date().toISOString(),serial,source:'manual tester assessment',checks:manual},null,2),'application/json');
$('#download-log').onclick=()=>save('mango-lab-result.txt',$('#output').textContent);
await refresh();setInterval(async()=>{await refresh();if($('#live').checked&&!document.hidden&&status?.online&&serial&&!status.jobs.some(j=>j.serial===serial&&['queued','running'].includes(j.status)))await command('screen');},3000);
