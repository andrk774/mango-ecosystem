const invisible=/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u;
function safe(text, max=128) {
  return typeof text==='string' && text.length<=max && !invisible.test(text) ? text.trim() : '';
}
function money(value, currency) {
  if(!/^\d{1,12}$/.test(value)||Number(value)<=0||!/^[A-Z]{3}$/.test(currency)) return '';
  return new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2})
    .format(Number(value)/100)+' '+currency;
}
function wifi(raw) {
  const out=new Map();
  let part='', escaped=false;
  for (const c of raw.slice(5)+';') {
    if(escaped){part+=c;escaped=false;continue;}
    if(c==='\\'){escaped=true;continue;}
    if(c!==';'){part+=c;continue;}
    const i=part.indexOf(':');
    const key=part.slice(0,i);
    if(i>0 && ['S','T'].includes(key)){
      if(out.has(key))throw new Error();
      out.set(key,safe(part.slice(i+1)));
    }
    part='';
  }
  const auth=(out.get('T')||'').toUpperCase();
  const label=['WPA','WPA2','WPA3','SAE','WPA2-EAP','WEP'].includes(auth)
    ? 'Указана защита '+auth : auth==='NOPASS'?'Открытая сеть без пароля':'Защита не определена';
  return {title:'Сеть Wi-Fi',who:out.get('S')||'Имя не распознано',
    advice:[label,'Проверьте имя сети у владельца. Подключение не выполнялось.']};
}
function field(params,key) {
  const items=params.getAll(key);
  if(items.length>1)throw new Error();
  return safe(items[0]);
}
function payment(who,amount,currency) {
  return {title:'Платёж',who:who||'Получатель не указан',seller:who||'',
    price:money(amount,currency),payment:true,
    advice:['Сумма и получатель взяты из кода. Сверьте их с заказом и экраном банка. Не переводите деньги для получения подарка.']};
}

export function classify(value,inspect) {
  const raw=value.trim();
  if(!raw || raw.length>4096)throw new Error();
  if(/^BEGIN:VCARD\r?\n/i.test(raw)){
    const names=raw.split(/\r?\n/).filter(s=>/^FN(?:;[^:]*)?:/i.test(s));
    const name=names.length===1?safe(names[0].slice(names[0].indexOf(':')+1)):'';
    return {title:'Контакт',who:name||'Имя не указано',
      advice:['Принадлежность контакта к Mango не подтверждена. Имя в визитке может выбрать любой отправитель.']};
  }
  if(invisible.test(raw))throw new Error();
  if(/^WIFI:/i.test(raw))return wifi(raw);
  if(/^ST0001[123]\|/.test(raw)){
    const pairs=raw.split('|').slice(1).map(item=>{
      const i=item.indexOf('=');
      if(i<1)throw new Error();
      return [item.slice(0,i),item.slice(i+1)];
    });
    const params=new URLSearchParams(pairs);
    return payment(field(params,'Name'),field(params,'Sum'),field(params,'Currency')||'RUB');
  }
  if(/^(?:sms|smsto):/i.test(raw)){
    const m=raw.match(/^(sms|smsto):(\+?[0-9-]{2,20})(?::(.*)|\?(.*))?$/i);
    if(!m)throw new Error();
    const text=m[3]!==undefined ? decodeURIComponent(m[3]) : field(new URLSearchParams(m[4]),'body');
    if(text && !safe(text,360))throw new Error();
    return {title:'СМС',who:m[2],text,advice:['За отправку может взиматься плата, особенно на короткие номера. Сообщение не отправлено.']};
  }
  if(/^otpauth:|^mango:\/\/(?:login|auth)(?:[/?#]|$)/i.test(raw))
    return {title:'Доступ к аккаунту',who:'Запрос авторизации',advice:['Не передавайте этот код. Не подтверждайте вход, который не начинали сами.']};
  if(/^mailto:/i.test(raw)){
    const address=raw.slice(7).split('?')[0];
    if(!/^[\w.+-]{1,64}@[\w.-]{1,180}$/.test(address))throw new Error();
    return {title:'Письмо',who:address,advice:['Проверьте адрес получателя. Письмо не создано.']};
  }
  if(/^tel:/i.test(raw))return {title:'Звонок',who:inspect(raw).phone,advice:['Вызов не начат. Проверьте номер по независимому источнику.']};
  if(!/^https?:\/\//i.test(raw))throw new Error();
  const url=new URL(raw), info=inspect(raw);
  if(url.protocol==='https:' && url.host==='qr.nspk.ru' && !url.username && !url.password){
    const item=payment('',field(url.searchParams,'sum'),field(url.searchParams,'cur').toUpperCase());
    item.advice.push('Код содержит адрес qr.nspk.ru. Название продавца нужно уточнить в приложении банка.');
    return item;
  }
  const login=/(?:^|\/)(?:login|authorize|oauth2?|auth|device|signin)(?:\/|$)/i.test(url.pathname);
  const advice=[...info.warnings];
  if(login)advice.push('Это может быть запрос входа. Не используйте его для получения бонуса.');
  advice.push(info.official?'Домен входит в список Mango. Подлинность конкретного QR-кода не подтверждена.':
    'Репутация сайта неизвестна. Условия возврата при оплате вне Mango зависят от продавца.');
  return {title:login?'Возможный вход':'Сайт',who:info.host,advice};
}

export function compareOrder(record,name,amount,currency) {
  const result=[];
  if(name.trim()){
    const normalize=s=>s.trim().normalize('NFC').replace(/\s+/g,' ').toLowerCase();
    result.push(!record.seller?'В коде нет имени для сравнения.':
      normalize(name)===normalize(record.seller)?'Названия совпадают.':'Названия различаются. Остановитесь и уточните получателя.');
  }
  if(amount.trim()){
    const match=amount.trim().match(/^(\d{1,10})(?:[.,](\d{1,2}))?$/);
    const expected=match?money(String(Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'))),currency):'';
    result.push(!expected?'Введите сумму больше нуля с точностью до копеек.':
      !record.price?'Сумма или валюта в коде не указана.':
      expected===record.price?'Сумма и валюта совпадают.':
      'Расхождение. В заказе '+expected+', в коде '+record.price+'. Не оплачивайте до уточнения.');
  }
  return result.join(' ');
}

export function showReader(host,{h,box,note,button,inspect}) {
  const file=h('input',{type:'file',accept:'image/png,image/jpeg',hidden:true,'aria-label':'Изображение с QR-кодом'});
  const status=h('p',{role:'status',class:'muted'});
  const output=box('qr-output');
  const choose=button('Выбрать снимок','antifraud',()=>file.click(),'primary');
  const reset=button('Очистить','close',()=>{clear();choose.focus()});
  let worker, timer;
  function stop(){
    clearTimeout(timer);
    worker?.terminate();
    worker=null;
    choose.disabled=false;
  }
  function clear(){
    stop();
    file.value='';
    status.textContent='';
    output.replaceChildren();
    reset.hidden=true;
  }
  function compare(record) {
    const input=(max,opt={})=>h('input',{type:'text',autocomplete:'off',spellcheck:'false',maxlength:max,...opt});
    const merchant=input(128,{placeholder:'Название в заказе'});
    const amount=input(13,{inputmode:'decimal',placeholder:'0,00'});
    const currency=h('select',{'aria-label':'Валюта заказа'},['RUB','USD','EUR','KZT','BYN','CNY'].map(s=>h('option',{value:s},s)));
    const diff=h('p',{role:'status'});
    for(const el of [merchant,amount,currency])el.addEventListener('input',()=>{
      diff.textContent=compareOrder(record,merchant.value,amount.value,currency.value);
      diff.classList.toggle('attention',/различаются|Расхождение|не указана/.test(diff.textContent));
    });
    return box('qr-order',h('h3',{},'Сверить с заказом'),h('label',{},'Продавец',merchant),
      box('qr-amount',h('label',{},'Сумма заказа',amount),h('label',{},'Валюта',currency)),diff);
  }
  function show(results){
    if(!results.length){status.textContent='Код не найден. Попробуйте обрезать снимок вокруг кода.';return;}
    const card=box('qr-card');
    const region=v=>v<38?0:v>62?2:1;
    const options=results.map(({text,x,y},i)=>{
      let record;
      try{record=classify(text,inspect);}catch{record={title:'Неизвестный формат',who:'Действие не определено',advice:['Не удалось надёжно прочитать назначение. Запросите другой код.']};}
      const position=['Сверху','Посередине','Снизу'][region(y)]+' '+['слева','по центру','справа'][region(x)];
      const entry=button((i+1)+'. '+position+' · '+record.title,null,()=>{
        options.forEach(b=>b.setAttribute('aria-pressed',String(b===entry)));
        const sms=record.text?button('Показать текст СМС',null,()=>sms.replaceWith(h('bdi',{dir:'auto'},record.text))):null;
        card.replaceChildren(h('h3',{},record.title),h('bdi',{dir:'auto'},record.who),
          ...(record.payment?[h('strong',{},record.price||'Точная сумма не указана')]:[]),
          ...(sms?[sms]:[]), ...record.advice.map(text=>note(text)),...(record.payment?[compare(record)]:[]));
        if (record.title==='Звонок'||record.title==='СМС') card.append(note('Номер отправителя можно подменить.'),
          h('a',{class:'text-link',href:'/safety#contacts'},'Официальные каналы Mango и SocialNet'));
      });
      return entry;
    });
    status.textContent=options.length===1?'Результат проверки':'Найдено кодов — '+options.length+'. Выберите нужный.';
    if(options.length>1)output.append(box('qr-options',options));
    output.append(card);
    if(options.length===1)options[0].click();
  }
  file.addEventListener('change',()=>{
    const source=file.files?.[0];
    clear();
    if(!source)return;
    reset.hidden=false;
    if(source.size>8*1024*1024 || !['image/png','image/jpeg'].includes(source.type)){
      status.textContent='Выберите PNG или JPEG до 8 МБ.';return;
    }
    status.textContent='Читаем код на устройстве…';
    choose.disabled=true;
    function fail(){
      stop();status.textContent='Не удалось прочитать изображение. Выберите PNG или JPEG до 16 Мп и обновите браузер.';
    }
    try{
      const task=worker=new Worker(new URL('./footprint-reader.js',import.meta.url));
      task.onerror=()=>{if(task===worker)fail()};
      task.onmessage=({data})=>{
        if(task!==worker)return;
        if(data.error)return fail();
        stop();
        if(!document.hidden && host.isConnected)show(data.hits);
      };
      timer=setTimeout(fail,12000);
      task.postMessage(source);
    }catch{fail()}
  });
  clear();
  host.replaceChildren(note('Снимок останется на устройстве. Сайт, оплата и приложения не откроются.'),
    box('safety-actions',choose,file,reset),status,output,note('PNG или JPEG · до 8 МБ и 16 Мп. При сворачивании результат очистится.'));
  return clear;
}
