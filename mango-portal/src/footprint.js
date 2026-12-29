import {day, footprintStore, hash, nonce} from './footprint-store.js';
import {identityFields} from './footprint-identity.js';

const defaultSettings = Object.freeze({enabled:false,days:30,location:false,interests:false});
const topics = new Map([
  ['socialnet','Публикации и сообщества'],['messenger','Общение'],['cloudbox','Файлы и документы']
]);
const signals = new Map([
  ['failed_burst','Несколько неудачных попыток входа подряд'],
  ['after_failures','Вход после серии ошибок']
]);
const credentials = new Set(['password','email','credential','credential_removed']);
const changes = new Set([...credentials,'profile','permission','permission_updated']);
const fiveMinutes = 300_000;
const unknownDevice = 'Устройство не определено';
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
  return [platform,browser].filter(Boolean).join(' · ')||unknownDevice;
}

function assess(entry,events) {
  const earlier=events.filter(e=>e.id!==entry.id && e.at<=entry.at);
  const recent=earlier.filter(e=>e.at>entry.at-fiveMinutes);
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
    if (entry.session && known.length && entry.device!==unknownDevice
        && !known.some(e=>e.device===entry.device)) {
      risk+=40;
      reasons.push(known.some(e=>e.device!==unknownDevice)
        ? 'Новая комбинация системы и браузера'
        : 'Устройство распознано впервые. Сравнить его с предыдущим не удалось');
    }
    if (recent.filter(e=>e.kind==='login'&&e.service===entry.service).length>=4) {
      risk+=40;
      reasons.push('Частые входы в один сервис за пять минут');
    }
  }
  if (entry.kind==='security') {
    risk+=80;
    reasons.push('Mango ID ограничил вход после неудачных попыток');
  }
  if (entry.kind==='credential_removed') {
    risk+=45;
    reasons.push('Из аккаунта удалён способ входа. Проверьте, что это сделали вы');
  }
  if (changes.has(entry.kind)) {
    if (failures>=3 || recent.some(e=>['login','alert'].includes(e.kind) && e.risk>=40)) {
      risk+=55;
      reasons.push('Изменение в аккаунте вскоре после ошибок или необычного входа');
    }
    if (credentials.has(entry.kind) && recent.some(e=>credentials.has(e.kind) &&
        e.kind!==entry.kind && e.at<entry.at)) {
      risk+=40;
      reasons.push('За пять минут изменились разные настройки входа или почты');
    }
  }
  return {risk:Math.min(100,risk),reasons};
}

// A region describes the moment of the user's explicit mark, not necessarily
// the login time. Older entries lack a mark time and cannot imply travel.
// Compute only in the personal view, never in the staff alert index or score.
function regionAlerts(state,events) {
  const result=new Map();
  if (!state?.settings.location) return result;
  const marked=events.filter(e=>e.region && e.session && Number.isSafeInteger(e.markedAt))
    .sort((a,b)=>a.markedAt-b.markedAt);
  const rad=Math.PI/180;
  for (let i=1;i<marked.length;i++) {
    const a=marked[i-1], b=marked[i];
    const hours=(b.markedAt-a.markedAt)/3_600_000;
    if (a.session===b.session || hours<=0 || hours>6) continue;
    const lat1=a.region.lat*rad, lat2=b.region.lat*rad;
    const delta=(a.region.lon-b.region.lon)*rad;
    const cosine=Math.sin(lat1)*Math.sin(lat2)+Math.cos(lat1)*Math.cos(lat2)*Math.cos(delta);
    const km=6371*Math.acos(Math.min(1,Math.max(-1,cosine)));
    // Discount 400 km per endpoint for rounding to the nearest 5° cell.
    if (km>2000 && km-800>1200*hours) result.set(b.id,a.id);
  }
  return result;
}
function personalSignal(event,alerts) {
  const previous=alerts.get(event.id);
  if (!previous) return event;
  return {
    risk:Math.min(100,event.risk+45),
    reasons:[...event.reasons,'Метки разных сеансов за короткое время оказались далеко друг от друга'],
    ack:event.markRead===previous && (event.risk<40 || event.ack)
  };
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
  async function view(s,{state,events},linked=false) {
    const settings=state?.settings??defaultSettings;
    const counts=new Map();
    const alerts=regionAlerts(state,events);
    const rows=events.map(e=>{
      if (settings.interests && e.topic===true && e.kind==='launch' && topics.has(e.service)) {
        counts.set(e.service,(counts.get(e.service)??0)+1);
      }
      const {id,at,service,kind,device,scopes}=e;
      const {risk,reasons,ack}=personalSignal(e,alerts);
      const current=!!e.session && e.session===sessionTag(s) && ['login','start'].includes(e.kind);
      return {id,at,service,kind,device,risk,reasons,ack,current,...(scopes?{scopes}:{}),
        ...(settings.location&&e.region?{region:e.region}:{})};
    });
    return {settings,events:rows,now:now(),linked,truncated:!!state?.truncated,
      access:await store.access(s.sub,state?.alias),
      ...(state?.review?{review:state.review}:{}),
      ...(state?.recovery?.length?{recovery:state.recovery}:{}),
      topics:[...counts].map(([id,count])=>({id,label:topics.get(id),count})).sort((a,b)=>b.count-a.count)};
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
      batch=await identity(s.sub,Math.max(since,lastSync-90_000,until-settings.days*day+1),{includeAccount:true});
    } catch {
      // A concurrent clear must win, even if the provider was down.
      return {snapshot:await store.load(s.sub),linked:false};
    }
    const snapshot=await store.edit(s.sub,(state,events)=>{
      if (state?.epoch!==epoch || state.lastSync>until) return;
      const ids=new Set(events.map(e=>e.id));
      const lateFailures=[];
      for (const row of batch.events.slice(0,500).sort((a,b)=>a.at-b.at)) {
        const fields=identityFields(row);
        if (!fields ||
          !Number.isSafeInteger(row.at) || row.at<state.since || row.at>until ||
          row.at<=until-state.settings.days*day || !row.id) continue;
        const id=hash(epoch,row.id).slice(0,32);
        if (ids.has(id)) continue;
        ids.add(id);
        const event={...make(state,{},row.kind,row.service,''),...fields,at:row.at,id};
        if (event.kind==='failed') lateFailures.push(event.at);
        events.unshift({...event,...assess(event,events)});
      }
      // A local portal login can already exist when its preceding Keycloak
      // failures arrive. Publish a newly elevated alert once, on that login.
      if (lateFailures.length) {
        const affected=events.filter(e=>(e.kind==='login'||changes.has(e.kind)) &&
          lateFailures.some(at=>at<e.at && e.at-at<fiveMinutes)).sort((a,b)=>a.at-b.at);
        for (const event of affected) {
          const signal=assess(event,events);
          if (signal.risk>event.risk) Object.assign(event,signal,{ack:false});
        }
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
        if (!body.location) for (const event of events) {
          delete event.region;
          delete event.markedAt;
          delete event.markRead;
        }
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
        if (action==='recovery') {
          if (!exact(body,'step','done') || !['access','password','bank','support','review'].includes(body.step) || typeof body.done!=='boolean') invalid();
          const steps=new Set(state.recovery||[]);
          if (body.done) steps.add(body.step);
          else steps.delete(body.step);
          if(steps.size) state.recovery=[...steps];
          else delete state.recovery;
        } else if (action==='privacy-clear') {
          if (!exact(body,'category','confirm') || body.confirm!==true ||
              !(body.category==='region'||topics.has(body.category))) invalid();
          for (const e of events) {
            if(body.category==='region') {
              delete e.region;
              delete e.markedAt;
              delete e.markRead;
            } else if (e.kind==='launch' && e.service===body.category) delete e.topic;
          }
        } else if (action==='privacy-review') {
          if (!exact(body,'days','checked') || ![7,30,90].includes(body.days) ||
              !exact(body.checked,'sessions','sharing','history') ||
              !Object.values(body.checked).every(value=>value===true)) invalid();
          const at=now();
          state.review={at,next:at+body.days*day};
        } else if (action==='ack') {
          if (!exact(body,'id') || typeof body.id!=='string') invalid();
          const alerts=regionAlerts(state,events);
          const event=events.find(e=>e.id===body.id && (e.risk>=40 || alerts.has(e.id)));
          if (!event) fail(404,'Предупреждение не найдено.');
          if (event.risk>=40) event.ack=true;
          if (alerts.has(event.id)) event.markRead=alerts.get(event.id);
        } else if (action==='region') {
          if (!state.settings.location) fail(403,'Отметки входов на карте выключены.');
          if (!exact(body,'lat','lon')||![body.lat,body.lon].every(n=>Number.isInteger(n)&&n%5===0)
              ||Math.abs(body.lat)>90||Math.abs(body.lon)>180) invalid();
          const current=events.find(e=>e.session && e.session===sessionTag(s) && ['login','start'].includes(e.kind));
          if (!current) fail(409,'Для текущего сеанса нет записи. Войдите в портал ещё раз.');
          if (current.markedAt && current.region?.lat===body.lat && current.region.lon===body.lon) return;
          current.region={lat:body.lat,lon:body.lon};
          current.markedAt=now();
          delete current.markRead;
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
    const alerts=regionAlerts(snapshot.state,snapshot.events);
    return {enabled:!!snapshot.state, unread:snapshot.events.filter(e=>{
      const {risk,ack}=personalSignal(e,alerts);
      return risk>=40 && !ack;
    }).length};
  }
  return {read,change,record,review,clearAudit,notice,observeRisk,allowed:store.allowed};
}
