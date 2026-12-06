export const AVATAR_LIMIT=16000;
export function scopeLabel(scope){
 const labels={profile:'Профиль и фото',email:'Электронная почта',address:'Адрес',phone:'Номер телефона',offline_access:'Доступ без открытого приложения',roles:'Роли доступа',profileScopeConsentText:'Профиль и фото',emailScopeConsentText:'Электронная почта',addressScopeConsentText:'Адрес',phoneScopeConsentText:'Номер телефона',offlineAccessScopeConsentText:'Доступ без открытого приложения',rolesScopeConsentText:'Роли доступа'};
 for(const value of [scope?.name,scope?.displayText]){
  if(typeof value!=='string')continue;
  const key=value.trim().replace(/^\$\{([^}]+)\}$/, '$1');
  if(labels[key])return labels[key];
 }
 for(const value of [scope?.displayText,scope?.name]){
  if(typeof value==='string'&&value.trim()&&!value.includes('${'))return value.trim();
 }
 return 'Дополнительное разрешение';
}
export function safeAvatar(value){return typeof value==='string'&&value.length<=AVATAR_LIMIT&&/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?value:'';}
export const services=[
 {id:'socialnet-web',name:'SocialNet',icon:'S',color:'blue',url:'https://social.mangoecosystem.ru/'},
 {id:'mango-messenger-web',name:'Messenger',icon:'↗',color:'purple',url:'https://messenger.mangoecosystem.ru/web/'},
 {id:'cloudbox-web',name:'CloudBox',icon:'☁',color:'green',url:'https://cloud.mangoecosystem.ru/'}
];
export function profileUpdate(original,form,avatar){
 // Never let a browser profile form submit roles, enabled or emailVerified.
 const attributes={...(original.attributes||{})};
 attributes.mangoAvatar=safeAvatar(avatar)?[safeAvatar(avatar)]:[];
 return {username:original.username,firstName:form.firstName.trim(),lastName:form.lastName.trim(),email:form.email.trim(),attributes};
}
export function exportData(profile,devices,applications){
 return {format:'mango-id-account-v1',exportedAt:new Date().toISOString(),scope:'Данные аккаунта Mango ID. Файлы, сообщения и публикации приложений не включены.',profile:{id:profile.id,username:profile.username,firstName:profile.firstName,lastName:profile.lastName,email:profile.email,emailVerified:profile.emailVerified,attributes:profile.attributes||{}},devices:devices.map(d=>({os:d.os,browser:d.browser,device:d.device,current:d.current,lastAccess:d.lastAccess,sessions:(d.sessions||[]).map(s=>({id:s.id,ipAddress:s.ipAddress,started:s.started,lastAccess:s.lastAccess,expires:s.expires,current:s.current,applications:(s.clients||[]).map(c=>({clientId:c.clientId,clientName:c.clientName}))}))})),applications:applications.map(c=>({clientId:c.clientId,clientName:c.clientName,inUse:c.inUse,userConsentRequired:c.userConsentRequired,grantedScopes:c.consent?.grantedScopes?.map(s=>({name:s.name,displayText:s.displayText}))||[]}))};
}
export function formatTime(value){if(!value)return '—';const date=new Date(value<1e12?value*1000:value);return Number.isNaN(date.getTime())?'—':date.toLocaleString('ru-RU',{dateStyle:'medium',timeStyle:'short'});}
