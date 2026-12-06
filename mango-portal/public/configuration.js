const $=s=>document.querySelector(s),toggle=$('#lab-enabled'),save=$('#save'),notice=$('#notice');
const adminURL=path=>($('meta[name=mango-admin-base]')?.content||'')+path;
let dirty=false,saving=false;
function render(state){
 if(!dirty)toggle.checked=state.enabled;
 toggle.disabled=saving;save.disabled=saving||!dirty;
 $('#configured').textContent=state.configured?'Да':'Не настроено';
 $('#agent').textContent=state.online?'Подключён':'Нет связи';
 $('#devices').textContent=String(state.devices);
 $('#lab-state').textContent=state.ready?'Готова к работе':!state.enabled?'Выключена':!state.configured?'Нужно подключение':!state.online?'Ожидает агента':'Ожидает устройство';
 $('#lab-state').classList.toggle('ready',state.ready);
 $('#open-lab').hidden=!state.ready;
 $('#lab-hint').textContent=state.ready?'Лаборатория доступна в меню на главной странице.':!state.enabled?'Лаборатория выключена и скрыта на главной. Новые команды не выполняются.':state.online?'Агент подключён, но готовых устройств нет. Подключите телефон и разрешите отладку по USB. Ссылка на главной скрыта.':'Лаборатория скрыта на главной до подключения агента. Откройте инструкцию подключения.';
}
async function request(method='GET',body){
 const res=await fetch(adminURL('/api/configuration/lab'),{method,cache:'no-store',headers:body?{'Content-Type':'application/json','X-CSRF-Token':$('meta[name=csrf-token]').content}:{},body:body?JSON.stringify(body):undefined});
 const data=await res.json();if(!res.ok)throw Error(data.error||'Не удалось получить настройки');return data;
}
toggle.addEventListener('change',()=>{dirty=true;save.disabled=false;notice.textContent='Есть несохранённые изменения.';});
$('#lab-form').addEventListener('submit',async event=>{
 event.preventDefault();if(saving)return;saving=true;toggle.disabled=true;save.disabled=true;notice.textContent='Сохраняем…';
 try{const state=await request('PUT',{enabled:toggle.checked});dirty=false;saving=false;render(state);notice.textContent='Настройки сохранены.';}
 catch(error){notice.textContent=error.message;saving=false;toggle.disabled=false;save.disabled=false;}
});
async function refresh(){if(saving||document.hidden)return;try{render(await request());}catch(error){notice.textContent=error.message;$('#lab-state').textContent='Состояние недоступно';$('#open-lab').hidden=true;toggle.disabled=true;save.disabled=true;}}
await refresh();setInterval(refresh,10000);
