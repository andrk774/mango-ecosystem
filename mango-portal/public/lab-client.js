const adminURL=path=>(document.querySelector('meta[name=mango-admin-base]')?.content||'')+path;
const $=s=>document.querySelector(s), csrf=$('meta[name=csrf-token]').content;
let serial='',status=null,selectedJob='',shownScreen='',busy=false,uploading=false;
const labels={verifyLaunch:'Проверка запуска',screen:'Экран',info:'Устройство',logs:'Logcat',apps:'Приложения',install:'Установка APK',launch:'Запуск',key:'Кнопка',tap:'Касание',swipe:'Прокрутка'};
const stages={queued:'в очереди',running:'выполняется',done:'готово',error:'ошибка'};
async function api(path,body){const response=await fetch(adminURL('/lab/api/'+path),{signal:AbortSignal.timeout(path==='live'?2400:12000),method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-CSRF-Token':csrf}:{},body:body?JSON.stringify(body):undefined});const data=await response.json();if(!response.ok)throw Error(data.error||'Ошибка запроса');return data;}
function notice(text){$('#notice').textContent=text;}
function save(name,text,type='text/plain'){const url=URL.createObjectURL(new Blob([text],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function command(action,extra={}){if(!serial)return;try{const {id}=await api('jobs',{serial,action,...extra});if(action!=='screen')selectedJob=id;notice('');await refresh();return id;}catch(e){notice(e.message);}}
function viewResult(job){selectedJob=job.id;$('#output').textContent=[labels[job.action],job.package,new Date(job.created).toLocaleString(),stages[job.status],job.error,job.result?.text].filter(Boolean).join('\n');}
const el=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
const device=()=>status?.agent?.devices.find(d=>d.serial===serial);
const canControl=()=>!!status?.online&&!!device()?.control;
const asLocal=ms=>new Date(ms-new Date(ms).getTimezoneOffset()*60000).toISOString().slice(0,16);
const pretty=ms=>new Date(ms).toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
const mode=text=>{$('#mode').textContent=text;};
const title=role=>role==='operator'?'Оператор':'Наблюдатель';
let point=null, liveURL='',generation=0,video=false,revision,groupKey='',lastAttempt=0,frameGeneration='';
function hideScreen(){
  const img=$('#screen');
  img.hidden=true;img.removeAttribute('src');$('#screen-empty').hidden=false;
  if(liveURL)URL.revokeObjectURL(liveURL);
  liveURL='';shownScreen='';point=null;$('#screen-time').textContent='';
}
function stopLive(){
  generation++;
  video=false;
  if(liveURL)hideScreen();
  mode('Снимки');
}
function choose(next){
  stopLive();hideScreen();serial=next;checklist();selectedJob='';$('#output').textContent='';
  $('#live').checked=false;
  $('#start').value=asLocal(Date.now()+60000);
}
function projectSelect(){
  const groups=status.groups||[];
  const hash=JSON.stringify(groups.map(g=>[g.id,g.name]));
  if(hash===groupKey)return;
  groupKey=hash;
  const list=$('#group-filter'),old=list.value;
  list.replaceChildren(new Option('Все проекты',''),...groups.map(g=>new Option(g.name,g.id)));
  if(status.admin)list.add(new Option('Без проекта','-'));
  if([...list.options].some(o=>o.value===old))list.value=old;
}
function renderBookings(d){
  const bookings=(status.reservations||[]).filter(r=>r.serial===serial);
  const now=Date.now(),active=bookings.find(r=>r.start<=now&&now<r.end);
  $('#slot').textContent=!serial?'Выберите телефон':active?
    (active.mine?'Вы забронировали до ':'Занят до ')+pretty(active.end):'Сейчас свободен · местное время';
  $('#reserve').hidden=!status.online||d?.role!=='operator';
  const list=$('#schedule');list.replaceChildren();
  for(const r of bookings){
    const item=el('div','');item.className='booking-item';
    item.append(el('strong',r.mine?'Ваша бронь':'Занято'),el('span',pretty(r.start)+' — '+pretty(r.end)));
    if(r.mine||status.admin){
      const cancel=el('button','Отменить');
      cancel.onclick=async()=>{
        if(!confirm('Отменить бронь на '+pretty(r.start)+'?'))return;
        try{await api('cancel',{id:r.id});notice('');await refresh();}catch(e){notice(e.message);}
      };
      item.append(cancel);
    }
    list.append(item);
  }
}
$('#reserve').onsubmit=async e=>{
  e.preventDefault();
  const start=new Date($('#start').value).getTime();
  try{
    await api('reserve',{serial,start,end:start+Number($('#duration').value)*60000});
    notice('');await refresh();
  }catch(e){notice(e.message);await refresh();}
};
function addMember(member){
  const line=el('div','');line.className='member';
  const input=el('input','');input.required=true;input.maxLength=128;
  input.setAttribute('aria-label','Идентификатор Mango ID');input.placeholder='Mango ID · sub';input.value=member?.sub||'';
  const select=el('select','');select.setAttribute('aria-label','Роль');
  for(const role of ['observer','operator'])select.add(new Option(title(role),role));
  select.value=member?.role||'observer';
  const remove=el('button','×');remove.type='button';remove.setAttribute('aria-label','Убрать участника');remove.onclick=()=>line.remove();
  line.append(input,select,remove);$('#members').append(line);
}
function fillProject(){
  const group=status.groups.find(g=>g.id===$('#edit-group').value);
  $('#project-error').textContent='';$('#project-name').value=group?.name||'';
  $('#remove-group').hidden=!group;
  $('#assign').replaceChildren();$('#members').replaceChildren();
  const phones=new Map((status.agent?.devices||[]).map(d=>[d.serial,d.model]));
  for(const s of group?.devices||[])if(!phones.has(s))phones.set(s,'Отключено');
  if(!phones.size)$('#assign').textContent='Подключите телефон к агенту.';
  for(const [id,model] of phones){
    const assigned=status.groups.find(g=>g.devices.includes(id));
    const label=el('label',''),check=el('input','');
    check.type='checkbox';check.value=id;check.checked=!!group&&assigned===group;
    check.disabled=!!assigned&&!check.checked;
    label.append(check,document.createTextNode(' '+model+' · '+id+(check.disabled?' · '+assigned.name:'')));
    $('#assign').append(label);
  }
  group?.members.forEach(addMember);
}
$('#manage').onclick=()=>{
  if(!status?.admin)return;
  revision=status.revision;
  const select=$('#edit-group');
  select.replaceChildren(new Option('Новая группа',''),...status.groups.map(g=>new Option(g.name,g.id)));
  select.value=status.groups.some(g=>g.id===$('#group-filter').value)?$('#group-filter').value:'';
  fillProject();$('#editor').showModal();
};
$('#edit-group').onchange=fillProject;
$('#dismiss').onclick=()=>$('#editor').close();
$('#add-member').onclick=()=>addMember();
async function saveProject(remove){
  try{
    const devices=[...document.querySelectorAll('#assign input:checked')].map(c=>c.value);
    const members=[...document.querySelectorAll('#members .member')].map(row=>({
      sub:row.querySelector('input').value.trim(),role:row.querySelector('select').value
    }));
    await api('projects',{revision,id:$('#edit-group').value,remove,name:$('#project-name').value,devices,members});
    $('#editor').close();notice('');await refresh();
  }catch(e){$('#project-error').textContent=e.message;}
}
$('#project-form').onsubmit=e=>{e.preventDefault();saveProject(false);};
$('#remove-group').onclick=()=>{if(confirm('Удалить группу и отозвать доступ её участников?'))saveProject(true);};
$('#group-filter').onchange=()=>{choose('');render();};
function render(){
  const online=status.online;
  $('#connection').textContent=online?'● Агент подключён':'○ Агент недоступен';
  $('#connection').className=online?'online':'offline';
  $('#manage').hidden=!status.admin;
  if(!status.admin&&$('#editor').open)$('#editor').close();
  projectSelect();
  const filter=$('#group-filter').value;
  const devices=(status.agent?.devices||[]).filter(d=>!filter||(d.group||'-')===filter);
  if(!devices.some(d=>d.serial===serial&&d.state==='device'))choose(devices.find(d=>d.state==='device')?.serial||'');
  const list=$('#devices');list.replaceChildren();
  if(!devices.length)list.append(el('p',online?'В этой группе пока нет подключённых устройств.':'Запустите агент на компьютере с телефоном.'));
  for(const d of devices){
    const b=el('button',d.model);b.className='device'+(d.serial===serial?' selected':'');
    b.disabled=!online||d.state!=='device';
    const project=status.groups?.find(g=>g.id===d.group)?.name;
    b.append(el('small',[project,d.serial,({device:'подключён',unauthorized:'разрешите отладку',offline:'нет связи'})[d.state]].filter(Boolean).join(' · ')));
    b.onclick=()=>{choose(d.serial);render();command('screen');};list.append(b);
  }
  const d=device();
  const context=JSON.stringify([serial,d?.group,d?.role,status.revision]);
  if(frameGeneration!==context){
    frameGeneration=context;stopLive();hideScreen();selectedJob='';$('#output').textContent='';
  }
  $('#device-title').textContent=d?.model||'Экран устройства';
  $('#role').textContent=d?title(d.role):'';
  $('#capture').disabled=$('#live').disabled=!online||!serial;
  document.querySelectorAll('[data-action],[data-key],#launch,#install,#apk,#log-package,#package').forEach(b=>b.disabled=!canControl()||uploading);
  $('#screen').classList.toggle('watching',!canControl());
  $('#screen-empty').hidden=!$('#screen').hidden;
  $('#screen-empty').textContent=serial?'Нажмите «Обновить экран»':'Выберите подключённое устройство';
  renderBookings(d);refreshChecks();
  const screen=status.jobs.find(j=>j.serial===serial&&j.action==='screen'&&j.status==='done');
  if(!online||!serial){stopLive();hideScreen();$('#live').checked=false;}
  else if(!video){
    if(screen&&Date.now()-screen.finished<60000){
      if(screen.id!==shownScreen){
        shownScreen=screen.id;
        $('#screen').src=adminURL('/lab/api/screen?serial='+encodeURIComponent(serial)+'&v='+screen.id);
        $('#screen-time').textContent='Снимок · '+new Date(screen.finished).toLocaleTimeString();
      }
    }else if(shownScreen)hideScreen();
  }
  const jobs=status.jobs.filter(j=>j.serial===serial);
  $('#jobs').replaceChildren();
  for(const job of jobs){
    const b=el('button',(labels[job.action]||job.action)+' · '+stages[job.status]);
    b.onclick=()=>viewResult(job);$('#jobs').append(b);
  }
  const job=jobs.find(j=>j.id===selectedJob);
  if(job)viewResult(job);
  else if(selectedJob){selectedJob='';$('#output').textContent='';}
}
async function refresh(){
  if(busy)return;
  busy=true;
  try{status=await api('status');render();}
  catch(e){
    stopLive();hideScreen();notice(e.message);
    status={online:false,jobs:[],groups:[],reservations:[]};render();
    $('#connection').textContent='Нет связи с сервером';
  }finally{busy=false;}
}
$('#screen').onload=()=>{if(!status?.online||!serial||document.hidden||!$('#screen').hasAttribute('src'))return;$('#screen').hidden=false;$('#screen-empty').hidden=true;};$('#screen').onerror=()=>{$('#screen').hidden=true;$('#screen-empty').hidden=false;};
$('#capture').onclick=()=>{$('#live').checked=false;stopLive();command('screen');};document.querySelectorAll('[data-action]').forEach(b=>b.onclick=()=>command(b.dataset.action,b.dataset.action==='logs'?{package:$('#log-package').value.trim()}:{} ));document.querySelectorAll('[data-key]').forEach(b=>b.onclick=async()=>{await command('key',{key:Number(b.dataset.key)});});
$('#launch').onclick=()=>command('launch',{package:$('#package').value.trim()});
const coords=e=>{const r=$('#screen').getBoundingClientRect();return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};};
$('#screen').onpointerdown=e=>{if(!canControl())return;point=coords(e);$('#screen').setPointerCapture(e.pointerId);};
$('#screen').onpointerup=e=>{if(!point||!canControl())return;const end=coords(e),start=point;point=null;if(Math.hypot(end.x-start.x,end.y-start.y)>.025)command('swipe',{...start,x2:end.x,y2:end.y});else command('tap',end);};$('#screen').onpointercancel=()=>{point=null;};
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
const checks=['Вход с Mango ID','Доставка push в фоне','Звонок и звук','Работа без Google-сервисов'];
const packages={'SocialNet':'com.socialnet.mobile','Mango Messenger':'com.mango.messenger','CloudBox':'ru.mangoecosystem.cloudbox'};
const manual=new Map();
function resultsFor(project){
  const key=JSON.stringify([serial,project]);
  if(!manual.has(key))manual.set(key,Object.fromEntries(checks.map(check=>[check,'not_tested'])));
  return manual.get(key);
}
function checklist(){
  const project=$('#project').value,results=resultsFor(project);
  $('#checklist').replaceChildren();
  for(const check of checks){
    const label=el('label',check);label.className='check';
    const select=document.createElement('select');
    for(const [value,text] of [['not_tested','Не проверено'],['passed','Пройдено'],['failed','Ошибка']])
      select.add(new Option(text,value));
    select.value=results[check];
    select.disabled=!serial;
    select.onchange=()=>{results[check]=select.value;};
    label.append(select);$('#checklist').append(label);
  }
}
function launchResults(){
  const pkg=packages[$('#project').value];
  return (status?.jobs||[]).filter(j=>j.serial===serial&&j.action==='verifyLaunch'&&j.package===pkg)
    .map(j=>({package:j.package,status:j.status,created:j.created,finished:j.finished,text:j.error||j.result?.text||''}));
}
function refreshChecks(){
  const latest=launchResults()[0],supported=status?.agent?.verifyLaunch;
  $('#verify-launch').disabled=!supported||!canControl()||uploading||['queued','running'].includes(latest?.status);
  $('#report').disabled=!serial;
  $('#launch-status').textContent=latest
    ?pretty(latest.created)+' · '+stages[latest.status]+'\n'+latest.text
    :supported?'Проверка запуска ещё не проводилась.':'Для проверки нужен подключённый агент с поддержкой проверки запуска.';
}
$('#project').onchange=()=>{checklist();refreshChecks();};
checklist();
$('#verify-launch').onclick=()=>command('verifyLaunch',{package:packages[$('#project').value]});
$('#report').onclick=()=>{
  if(!serial)return;
  const project=$('#project').value;
  const report={generatedAt:new Date().toISOString(),serial,model:device()?.model,project,
    package:packages[project],launchTests:launchResults(),manualChecks:resultsFor(project)};
  save('mango-android-checks.json',JSON.stringify(report,null,2),'application/json');
};
$('#download-log').onclick=()=>save('mango-lab-result.txt',$('#output').textContent);
function wantsScreen(){
  return $('#live').checked&&!document.hidden&&status?.online&&serial;
}
async function snapshot(){
  if(wantsScreen()&&!video&&!status.jobs.some(j=>j.serial===serial&&['queued','running'].includes(j.status)))
    await command('screen');
}
async function startLive(){
  if(!wantsScreen()||video)return;
  if(!status.agent.live){
    mode('Снимки · видео недоступно');
    return snapshot();
  }
  video=true;
  const ticket=++generation,phone=serial;
  lastAttempt=Date.now();
  mode('Подключение…');
  let id='',after='',last=Date.now(),renew=0;
  try{
    while(generation===ticket&&wantsScreen()){
      if(Date.now()>=renew){
        const session=await api('live',{serial:phone});
        if(ticket!==generation)return;
        id=session.id;renew=Date.now()+2500;
      }
      const query=new URLSearchParams({serial:phone,id,after});
      const r=await fetch(adminURL('/lab/api/frame?'+query),{cache:'no-store',signal:AbortSignal.timeout(1800)});
      if(!r.ok)throw Error('Кадр недоступен');
      if(r.status===200){
        const blob=await r.blob();
        if(ticket!==generation||!wantsScreen())return;
        if(blob.type!=='image/jpeg')throw Error('Нет видеопотока');
        const previous=liveURL;
        liveURL=URL.createObjectURL(blob);
        $('#screen').src=liveURL;
        if(previous)URL.revokeObjectURL(previous);
        after=r.headers.get('X-Frame-Id');
        last=Date.now();mode('● В эфире');
        $('#screen-time').textContent='Видео · '+new Date(last).toLocaleTimeString();
      }else if(Date.now()-last>4500)throw Error('Нет новых кадров');
      await new Promise(resolve=>setTimeout(resolve,250));
    }
  }catch{
    if(ticket!==generation)return;
    stopLive();lastAttempt=Date.now();
    mode('Снимки · повтор через 20 с');
    await snapshot();
  }
}
$('#live').onchange=()=>{if($('#live').checked)startLive();else{stopLive();render();}};
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){stopLive();hideScreen();}
  else refresh().then(startLive);
});
window.addEventListener('pagehide',stopLive);
await refresh();
setInterval(async()=>{
  if(document.hidden)return;
  await refresh();
  if(!wantsScreen()||video)return;
  if(status.agent.live&&Date.now()-lastAttempt>20000)startLive();
  else await snapshot();
},3000);
