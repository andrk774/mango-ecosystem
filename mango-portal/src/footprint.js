import {day, footprintStore, hash, nonce} from './footprint-store.js';

const defaultSettings = Object.freeze({enabled:false,days:30,location:false,interests:false});
const topics = new Map([
  ['socialnet','Публикации и сообщества'],['messenger','Общение'],['cloudbox','Файлы и документы']
]);
const signals = new Map([
  ['failed_burst','Несколько неудачных попыток входа подряд'],
  ['after_failures','Вход после серии ошибок']
]);
export const fail = (status,message) => { throw Object.assign(new Error(message),{status,publicMessage:message}); };
const invalid = () => fail(422,'Проверьте параметры запроса.');
const exact = (obj,...keys) => obj && typeof obj==='object' && !Array.isArray(obj)
  && Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
const denied = () => fail(409,'Сначала включите историю в настройках.');

// Do not persist the original browser string or a cross-site device fingerprint.
export function deviceLabel(agent='') {
  const s=String(agent).slice(0,512);
  const platform=/android/i.test(s)?'Android':/ipad|iphone|ipod/i.test(s)?'iOS':
    /windows/i.test(s)?'Windows':/macintosh/i.test(s)?'macOS':/linux/i.test(s)?'Linux':'';
  const browser=/Edg\//.test(s)?'Edge':/YaBrowser/.test(s)?'Яндекс Браузер':
    /Firefox|FxiOS/.test(s)?'Firefox':/Chrome|CriOS/.test(s)?'Chrome':/Safari/.test(s)?'Safari':'';
  return [platform,browser].filter(Boolean).join(' · ')||'Устройство не определено';
}

function assess(entry,events) {
  const earlier=events.filter(e=>e.at<=entry.at);
  const recent=earlier.filter(e=>e.at>entry.at-300_000);
  const failures=recent.filter(e=>e.kind==='failed').length;
  let risk=0;
  const reasons=[];
  if (entry.kind==='failed' && failures>=4) {
    risk+=55;
    reasons.push(signals.get('failed_burst'));
  }
  if (entry.kind==='login') {
    if (failures>=3) {risk+=45;reasons.push(signals.get('after_failures'));}
    const known=earlier.filter(e=>e.session && ['login','start'].includes(e.kind));
    if (entry.session && known.length && entry.device!=='Устройство не определено'
        && !known.some(e=>e.device===entry.device)) {
      risk+=40;
      reasons.push('Новая комбинация системы и браузера');
    }
    if (recent.filter(e=>e.kind==='login'&&e.service===entry.service).length>=4) {
      risk+=40;
      reasons.push('Частые входы в один сервис за пять минут');
    }
  }
  return {risk:Math.min(100,risk),reasons};
}

export function createFootprint({redis,issuer,identity=null,now=Date.now}) {
  const store=footprintStore(redis,issuer);
  const sessionTag=s=>s.id?hash('session',s.id):'';
  const make=(state,s,kind,service,ua)=>({
    id:nonce(), account:state.alias, at:now(), kind, service, device:deviceLabel(ua),
    session:sessionTag(s), risk:0, reasons:[], ack:false
  });
  function pack(state,events) {
    const min=Math.max(state.since,now()-state.settings.days*day+1);
    const kept=events.filter(e=>e.at>=min).sort((a,b)=>b.at-a.at);
    if (kept.length>500) state.truncated=true;
    return {state,events:kept.slice(0,500)};
  }
  function view(s,{state,events},linked=false) {
    const settings=state?.settings??defaultSettings;
    const counts=new Map();
    const rows=events.map(e=>{
      if (settings.interests && e.topic===true && e.kind==='launch' && topics.has(e.service)) {
        counts.set(e.service,(counts.get(e.service)??0)+1);
      }
      const {id,at,service,kind,device,risk,reasons,ack}=e;
      const current=!!e.session && e.session===sessionTag(s) && ['login','start'].includes(e.kind);
      return {id,at,service,kind,device,risk,reasons,ack,current,
        ...(settings.location&&e.region?{region:e.region}:{})};
    });
    return {settings,events:rows,now:now(),linked,truncated:!!state?.truncated,
      topics:[...counts].map(([id,count])=>({label:topics.get(id),count})).sort((a,b)=>b.count-a.count)};
  }
  const importing=new Map();
  async function sync(s,loaded) {
    let snapshot=loaded||await store.load(s.sub);
    if (!identity || !snapshot.state) return {snapshot,linked:false};
    const {epoch,since,lastSync=0,settings}=snapshot.state;
    const until=now();
    if (since>until || (lastSync && lastSync>until-60_000)) return {snapshot,linked:!!lastSync};
    // Coalesce concurrent dashboard requests, never cache a user's event list.
    if (importing.has(epoch)) {
      await importing.get(epoch).catch(()=>{});
      const fresh=await store.load(s.sub);
      return {snapshot:fresh,linked:fresh.state?.epoch===epoch && !!fresh.state.lastSync};
    }
    const update=importEvents(s,epoch,since,lastSync,settings,until);
    importing.set(epoch,update);
    try { return await update; }
    finally { importing.delete(epoch); }
  }
  async function importEvents(s,epoch,since,lastSync,settings,until) {
    let batch;
    try {
      batch=await identity(s.sub,Math.max(since,lastSync-90_000,until-settings.days*day+1));
    } catch {
      // A concurrent clear must win, even if the provider was down.
      return {snapshot:await store.load(s.sub),linked:false};
    }
    const snapshot=await store.edit(s.sub,(state,events)=>{
      if (state?.epoch!==epoch || state.lastSync>until) return;
      const ids=new Set(events.map(e=>e.id));
      for (const row of batch.events.slice(0,500).sort((a,b)=>a.at-b.at)) {
        if (!['login','failed','logout'].includes(row.kind) ||
          !['portal','id','socialnet','messenger','cloudbox'].includes(row.service) ||
          !Number.isSafeInteger(row.at) || row.at<state.since || row.at>until ||
          row.at<=until-state.settings.days*day || !row.id) continue;
        const id=hash(epoch,row.id).slice(0,32);
        if (ids.has(id)) continue;
        ids.add(id);
        const event={...make(state,{},row.kind,row.service,''),at:row.at,id};
        events.unshift({...event,...assess(event,events)});
      }
      state.lastSync=until;
      if (batch.truncated) state.truncated=true;
      return pack(state,events);
    });
    return {snapshot,linked:snapshot.state?.epoch===epoch};
  }
  async function read(s) {
    const {snapshot,linked}=await sync(s);
    return view(s,snapshot,linked);
  }
  async function change(s,ua,action,body) {
    const result=await store.edit(s.sub,(state,events)=>{
      if (action==='settings') {
        if (!exact(body,'enabled','days','location','interests') ||
            ![7,30,90].includes(body.days) ||
            ![body.enabled,body.location,body.interests].every(x=>typeof x==='boolean')) invalid();
        if (!body.enabled) return state?null:undefined;
        if (!state) {
          state={alias:nonce().slice(0,16),epoch:nonce(),since:now(),settings:defaultSettings};
          events=[make(state,s,'start','portal',ua)];
        }
        if (!body.location) for (const event of events) delete event.region;
        if (!body.interests) for (const event of events) delete event.topic;
        // Increasing retention must not backfill an already expired period.
        state.since=Math.max(state.since,now()-Math.min(body.days,state.settings.days)*day+1);
        state.settings=body;
      } else if (action==='clear') {
        if (!exact(body,'confirm')||body.confirm!==true) invalid();
        if (!state) return;
        state={settings:state.settings,epoch:nonce(),since:now()+1,alias:nonce().slice(0,16)};
        events=[];
      } else {
        if (!state) denied();
        if (action==='ack') {
          if (!exact(body,'id') || typeof body.id!=='string') invalid();
          const event=events.find(e=>e.id===body.id && e.risk>=40);
          if (!event) fail(404,'Предупреждение не найдено.');
          event.ack=true;
        } else if (action==='region') {
          if (!state.settings.location) fail(403,'Отметки входов на карте выключены.');
          if (!exact(body,'lat','lon')||![body.lat,body.lon].every(n=>Number.isInteger(n)&&n%5===0)
              ||Math.abs(body.lat)>90||Math.abs(body.lon)>180) invalid();
          const current=events.find(e=>e.session && e.session===sessionTag(s) && ['login','start'].includes(e.kind));
          if (!current) fail(409,'Для текущего сеанса нет записи. Войдите в портал ещё раз.');
          current.region={lat:body.lat,lon:body.lon};
        } else invalid();
      }
      return pack(state,events);
    });
    return view(s,result,!!(identity&&result.state?.lastSync));
  }
  async function record(s,kind,ua,service='portal') {
    if (!s?.sub || !s.id) return;
    if (!(kind==='launch' ? (topics.has(service)||service==='id') :
      (service==='portal' && ['login','logout'].includes(kind)))) invalid();
    const at=now();
    const id=nonce();
    const saved=await store.edit(s.sub,(state,events)=>{
      if (!state || at<state.since) return;
      const event={...make(state,s,kind,service,ua),at,id};
      if (state.settings.interests && kind==='launch' && topics.has(service)) event.topic=true;
      if (events.some(e=>e.session===event.session && e.kind===kind && e.service===service &&
          (kind!=='launch' || e.at>=at-5000))) return;
      return pack(state,[{...event,...assess(event,events)},...events]);
    });
    return saved.events.some(e=>e.id===id);
  }
  // Only the result of the already authenticated server-side Anti-Fraud call
  // can add an alert. The browser cannot set a score or pass arbitrary reasons.
  async function observeRisk(s,risk) {
    if (!Number.isInteger(risk?.score)||risk.score<40||risk.score>100||!Array.isArray(risk.reasons)) return;
    const reasons=[...new Set(risk.reasons.filter(k=>signals.has(k)).map(k=>signals.get(k)))];
    if (!reasons.length) return;
    await store.edit(s.sub,(state,events)=>{
      if (!state) return;
      const session=sessionTag(s);
      if (!session || !events.some(e=>e.session===session&&e.kind==='login') ||
          events.some(e=>e.session===session&&e.kind==='alert')) return;
      const alert=make(state,s,'alert','antifraud','');
      return pack(state,[{...alert,risk:risk.score,reasons},...events]);
    });
  }
  async function review(s,body=null) {
    if (body!==null && (!exact(body,'id','reason')||typeof body.id!=='string'||
        !/^[a-f0-9]{32}$/.test(body.id)||!['investigation','support','incident'].includes(body.reason))) invalid();
    const result=await store.review(s.sub,body?.id,body?.reason);
    if (!result) fail(404,'Предупреждение больше недоступно.');
    return result;
  }
  async function clearAudit(s,body) {
    if (!exact(body,'confirm','version') || body.confirm!==true ||
        typeof body.version!=='string' || !/^[a-f0-9]{32}$/.test(body.version)) invalid();
    const lastClear=await store.clearAudit(s.sub,body.version);
    if (!lastClear) fail(409,'Журнал изменился. Обновите список и подтвердите очистку заново.');
    return {now:lastClear.at,audit:[],auditVersion:null,lastClear};
  }
  async function notice(s) {
    const snapshot=await store.load(s.sub);
    // Never wait on the identity provider to serve the main page.
    if (identity && snapshot.state) void sync(s,snapshot).catch(()=>{});
    return {enabled:!!snapshot.state, unread:snapshot.events.filter(e=>e.risk>=40&&!e.ack).length};
  }
  return {read,change,record,review,clearAudit,notice,observeRisk,allowed:store.allowed};
}
