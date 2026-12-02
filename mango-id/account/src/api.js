export function createAccountAPI(keycloak,environment){
 const base=new URL(`/realms/${encodeURIComponent(environment.realm)}/account/`,environment.serverBaseUrl);
 if(base.origin!==location.origin)throw Error('Неверный адрес Mango ID');
 return async function request(path='',options={}){
  const url=new URL(path,base);
  if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname))throw Error('Неверный запрос');
  await keycloak.updateToken(30);
  const response=await fetch(url,{...options,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json',Authorization:`Bearer ${keycloak.token}`},body:options.body===undefined?undefined:JSON.stringify(options.body)});
  if(!response.ok){
   if(response.status===401)throw Error('Сеанс истёк. Обновите страницу и войдите снова.');
   if(response.status===403)throw Error('Действие недоступно для этого аккаунта.');
   let result;try{result=await response.json();}catch{}
   const field=result?.errors?.[0]?.field;
   throw Error(response.status===400?`Проверьте ${field==='email'?'адрес почты':field==='firstName'?'имя':field==='lastName'?'фамилию':'введённые данные'}. Изменения не сохранены.`:'Не удалось выполнить запрос. Повторите позже.');
  }
  if(response.status===204||response.headers.get('content-length')==='0')return null;
  const text=await response.text();return text?JSON.parse(text):null;
 };
}
