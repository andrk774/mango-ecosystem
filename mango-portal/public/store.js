document.querySelectorAll('.store-download').forEach(link=>{
 const card=link.closest('.store-card'),area=card.querySelector('.store-progress'),bar=area.querySelector('progress'),status=area.querySelector('[role=status]'),cancel=area.querySelector('button');
 const label=link.querySelector('.store-download-label'),fill=link.querySelector('.store-button-progress');
 let controller;
 const state=(value,text)=>{card.dataset.download=value;link.setAttribute('aria-busy',String(value==='connecting'||value==='downloading'));if(label)label.textContent=text;};
 const progress=value=>{bar.value=value;if(fill)fill.value=value;};
 cancel.addEventListener('click',()=>controller?.abort());
 link.addEventListener('click',async event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();if(controller)return;
  controller=new AbortController();area.hidden=false;progress(0);status.textContent='Подключение к серверу…';link.setAttribute('aria-disabled','true');cancel.hidden=false;state('connecting','Подключение…');
  try{
   const response=await fetch(link.href,{signal:controller.signal});if(!response.ok)throw Error('Не удалось скачать файл. Попробуйте ещё раз.');
   const total=Number(response.headers.get('Content-Length'));
   if(!Number.isFinite(total)||total<=0||!response.body)throw Error('Не удалось определить размер файла.');
   if(total>64*1024*1024){
    await response.body.cancel();
    state('success','Скачать ещё раз');status.textContent='Сохранение через браузер';location.assign(link.href);return;
   }
   const reader=response.body.getReader(),parts=[];let received=0,last=-1;
   state('downloading','Скачивание · 0%');
   for(;;){
    const {value,done}=await reader.read();if(done)break;received+=value.length;
    if(received>total)throw Error('Размер файла изменился. Обновите страницу.');parts.push(value);
    const pct=Math.floor(received/total*100);progress(pct);
    if(pct!==last){if(label)label.textContent=`Скачивание · ${pct}%`;status.textContent=`${pct}% · ${(received/1048576).toFixed(1)} из ${(total/1048576).toFixed(1)} МБ`;last=pct;}
   }
   if(received!==total)throw Error('Загрузка прервалась. Попробуйте ещё раз.');
   const object=URL.createObjectURL(new Blob(parts,{type:'application/vnd.android.package-archive'})),a=document.createElement('a');
   a.href=object;a.download=link.href.split('/').pop();document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(object),60000);
   progress(100);state('success','Скачать ещё раз');status.textContent='Файл передан браузеру для сохранения';
  }catch(e){
   const cancelled=controller.signal.aborted;controller.abort();progress(0);
   state(cancelled?'cancelled':'error',cancelled?'Скачать APK':'Повторить скачивание');
   status.textContent=cancelled?'Скачивание отменено':e.message;
  }finally{
   controller=null;if(document.activeElement===cancel)link.focus({preventScroll:true});cancel.hidden=true;link.removeAttribute('aria-disabled');
  }
 });
});
