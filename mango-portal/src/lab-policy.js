import {randomUUID} from 'node:crypto';
import {opsAccess} from './ops-access.js';

const policyKey='mango:portal:lab:policy';
const roles=new Set(['observer','operator']);
const serial=/^[a-zA-Z0-9._:-]{1,100}$/;
const parse=raw=>raw?JSON.parse(raw):{revision:0,groups:[],reservations:[]};
export const readPolicy=async redis=>parse(await redis.get(policyKey));
export const failure=(status,message)=>Object.assign(new Error(message),{labStatus:status});
export const projectFor=(state,id)=>state.groups.find(g=>g.devices.includes(id));
export const isMember=(group,sub)=>group.members.find(m=>m.sub===sub)?.role;
export const hasLabRole=(state,sub)=>!!sub&&state.groups.some(g=>isMember(g,sub));
export function permission(state,owners,sub,id,now=Date.now()){
  const group=projectFor(state,id);
  const admin=!!sub&&opsAccess({sub},owners)===200;
  const role=admin?'operator':group&&isMember(group,sub);
  const reservation=state.reservations.find(r=>r.serial===id&&r.start<=now&&r.end>now);
  return {role,group:group?.id||'',generation:group?.generation||'',
    control:role==='operator'&&(!reservation||reservation.sub===sub),admin};
}
export function allowed(state,owners,job){
  const p=permission(state,owners,job.actor,job.serial);
  return !!p.role && p.generation===(job.generation||'') && (job.action==='screen'||p.control);
}
export function publicPolicy(state,sub,admin,now=Date.now()){
  const groups=state.groups.filter(g=>admin||isMember(g,sub));
  return {
    admin,revision:state.revision,
    groups:groups.map(g=>admin?g:{id:g.id,name:g.name,role:isMember(g,sub),devices:g.devices}),
    reservations:state.reservations.filter(r=>r.end>now&&(admin||groups.some(g=>g.devices.includes(r.serial))))
      .map(({id,serial,start,end,sub:owner})=>({id,serial,start,end,mine:owner===sub}))
  };
}

function editProject(state,input,devices){
  if(state.revision!==input.revision)throw failure(409,'Настройки изменились. Откройте группу заново.');
  const previous=state.groups.find(g=>g.id===input.id);
  if(input.id&&!previous)throw failure(404,'Группа не найдена');
  if(input.remove&&!previous)throw failure(400,'Выберите группу');
  const other=state.groups.filter(g=>g!==previous);
  const assigned=other.flatMap(g=>g.devices);
  const next=input.remove?[]:input.devices;
  const members=input.remove?[]:input.members;
  const name=typeof input.name==='string'?input.name.trim():'';
  if(!input.remove&&(!name||name.length>64||other.length>=64||other.some(g=>g.name.toLowerCase()===name.toLowerCase())))
    throw failure(400,'Укажите уникальное название проекта до 64 символов');
  if(!Array.isArray(next)||next.length>32||new Set(next).size!==next.length||
    next.some(s=>typeof s!=='string'||!serial.test(s)||(!previous?.devices.includes(s)&&!devices.includes(s))))
    throw failure(400,'Выберите устройства из списка агента');
  if(next.some(s=>assigned.includes(s)))throw failure(409,'Телефон уже назначен другому проекту');
  if(!Array.isArray(members)||members.length>64||members.some(m=>!roles.has(m?.role)||typeof m.sub!=='string'||
     !/^[^\s\x00-\x1f]{1,128}$/.test(m.sub))||new Set(members.map(m=>m.sub)).size!==members.length)
    throw failure(400,'Проверьте роли и уникальность идентификаторов Mango ID');
  const before=previous?.devices||[];
  if(state.reservations.some(r=>before.includes(r.serial)!==next.includes(r.serial)))
    throw failure(409,'Отмените бронирование перед переносом устройства');
  // A group edit invalidates captured images and pending actions for that group.
  if(!input.remove)other.push({id:previous?.id||randomUUID(),generation:randomUUID(),name,devices:next,
    members:members.map(({sub,role})=>({sub,role}))});
  state.groups=other;
  state.revision++;
}
export function applyChange(state,owners,sub,action,input,devices,now=Date.now()){
  const admin=opsAccess({sub},owners)===200;
  state.reservations=state.reservations.filter(r=>r.end>now);
  if(action==='projects'){
    if(!admin)throw failure(403,'Только администратор может менять проекты');
    editProject(state,input,devices);
    state.reservations=state.reservations.filter(r=>permission(state,owners,r.sub,r.serial).role==='operator');
  }else if(action==='cancel'){
    const item=state.reservations.find(r=>r.id===input.id);
    if(!item||(!admin&&item.sub!==sub))throw failure(403,'Отменить можно только свою бронь');
    state.reservations=state.reservations.filter(r=>r!==item);
  }else{
    const {serial,start,end}=input;
    if(permission(state,owners,sub,serial).role!=='operator')throw failure(403,'Нет права бронировать устройство');
    if(!devices.includes(serial))throw failure(409,'Устройство недоступно');
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<now-60000||end<=now||
      end<=start||end-start>86400000||start>now+90*86400000)
      throw failure(400,'Укажите время в пределах 90 дней и длительность до суток');
    if(state.reservations.some(r=>r.serial===serial&&r.start<end&&start<r.end))
      throw failure(409,'Этот интервал уже занят. Выберите другое время.');
    if(state.reservations.length>=512)throw failure(409,'Расписание заполнено');
    state.reservations.push({id:randomUUID(),serial,sub,start,end});
    state.reservations.sort((a,b)=>a.start-b.start);
  }
  return state;
}

// Compare-and-set keeps overlapping requests from two portal replicas from both succeeding.
const replace="if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]);return 1";
export async function updatePolicy(redis,...args){
  for(let attempt=0;attempt<6;attempt++){
    const raw=await redis.get(policyKey);
    const next=applyChange(parse(raw),...args);
    if(await redis.eval(replace,{keys:[policyKey],arguments:[raw||'',JSON.stringify(next)]}))return next;
  }
  throw failure(409,'Расписание изменилось. Повторите запрос.');
}
