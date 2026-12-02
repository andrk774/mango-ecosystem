import React,{useEffect,useRef,useState} from 'react';
import './username.css';

export function UsernameSection({keycloak,refreshProfile}){
 const [data,setData]=useState(null),[name,setName]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const request=useRef(null),alive=useRef(true),initial=useRef(false);
 async function api(body){
  await keycloak.updateToken(30);
  const response=await fetch('/api/identity/username',{method:body?'POST':'GET',cache:'no-store',credentials:'same-origin',redirect:'error',headers:{Authorization:`Bearer ${keycloak.token}`,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  let result;try{result=await response.json();}catch{throw Error('Сервис синхронизации временно недоступен.');}
  if(!response.ok)throw Error(result.error||'Не удалось выполнить запрос.');return result;
 }
 async function load(){try{const value=await api();if(!alive.current)return;setData(value);if(!initial.current){setName(value.username);initial.current=true;}return value;}catch(e){if(alive.current)setError(e.message);}}
 useEffect(()=>{alive.current=true;load();return()=>{alive.current=false;};},[]);
 const pending=data?.operation?.pending;
 useEffect(()=>{if(!pending)return;const timer=setInterval(async()=>{const value=await load();if(value&&!value.operation?.pending){await refreshProfile();}},5000);return()=>clearInterval(timer);},[pending]);
 async function submit(check){
  setBusy(true);setError('');setNotice('');
  try{
   const username=name.trim().toLowerCase();
   if(!check&&(!request.current||request.current.username!==username))request.current={username,id:crypto.randomUUID()};
   const result=await api({username,expected:data.username,check_only:check,request_id:check?'':request.current.id});
   if(check){setNotice('Имя свободно во всех подключённых сервисах.');}
   else{
    setData(previous=>({...previous,operation:result.operation}));
    const value=await load();
    if(value?.operation?.stage==='complete'){await refreshProfile();request.current=null;setName(value.username);}
    if(value?.operation?.stage==='failed')request.current=null;
   }
  }catch(e){setError(e.message);if(!check)await load();}
  finally{if(alive.current)setBusy(false);}
 }
 const unavailable=data?.services.some(s=>!s.available);
 return <section className="card username-card" aria-labelledby="username-title">
  <div className="username-heading"><span className="icon green" aria-hidden="true">@</span><div><h2 id="username-title">Единое имя пользователя</h2><p>Один логин для Mango ID и связанных профилей.</p></div></div>
  <p>При смене логина сохраняются ваши файлы, переписка и настройки. Непривязанные аккаунты не изменяются.</p>
  {error&&<p className="alert error" role="alert">{error}</p>}
  {notice&&<p className="alert success" role="status">{notice}</p>}
  {data?.operation&&<p className={'alert '+(data.operation.stage==='failed'?'error':'success')} role="status">{data.operation.pending?'Синхронизация выполняется. Можно закрыть страницу — операция продолжится.':data.operation.message}</p>}
  {!data?<button className="secondary" type="button" disabled={busy} onClick={()=>{setError('');load();}}>Обновить состояние</button>:<>
   <div className="username-services" aria-label="Связанные профили">{data.services.map(s=><div className="username-service" key={s.service}><strong>{s.service}</strong><span className={!s.available?'username-warning':'muted'}>{!s.available?'Временно недоступен':s.linked?'@'+s.username:'Аккаунт не привязан'}</span></div>)}</div>
   <form onSubmit={e=>{e.preventDefault();submit(false);}}>
    <label htmlFor="shared-username">Новый логин<input id="shared-username" name="sharedUsername" autoComplete="off" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={32} pattern="[A-Za-z0-9_]{3,32}" required value={name} disabled={busy||pending} onChange={e=>{setName(e.target.value);setNotice('');}} aria-describedby="username-rules"/></label>
    <small id="username-rules">3–32 латинские буквы, цифры или знак _. Буквы сохраняются в нижнем регистре.</small>
    <div className="actions"><button type="submit" disabled={busy||pending||unavailable||!name.trim()}>{busy?'Проверка…':pending?'Синхронизация…':'Изменить логин'}</button><button type="button" className="secondary" disabled={busy||pending||unavailable} onClick={()=>submit(true)}>Проверить имя</button><button type="button" className="quiet" disabled={busy} onClick={()=>{setError('');load();}}>Обновить</button></div>
   </form>
   <p className="muted username-footnote">После смены обновите открытые приложения. В клиентах WebDAV укажите новый логин; пароль остаётся прежним. В адресах CalDAV и CardDAV также замените старый логин новым.</p>
  </>}
 </section>;
}
