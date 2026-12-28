// Store each event separately so its expiry does not depend on another login.
// Indexes contain opaque IDs only. A clear/revoke races safely with delayed
// identity imports because both the account revision and consent epoch matter.
import {createHash, randomBytes} from 'node:crypto';

export const day = 86_400_000;
export const hash = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
export const nonce = () => randomBytes(16).toString('hex');

const read = `
local raw=redis.call('GET',KEYS[1])
if not raw then return {} end
local result={raw}
for _,id in ipairs(cjson.decode(raw).ids) do
  local entry=redis.call('GET',KEYS[2]..id)
  if entry then table.insert(result,entry) end
end
return result`;

const commit = `
local raw=redis.call('GET',KEYS[1]) or ''
if raw~=ARGV[1] then return 0 end
local updates=cjson.decode(ARGV[3])
local drop=cjson.decode(ARGV[4])
local alerts=cjson.decode(redis.call('GET',KEYS[3]) or '[]')
local nextAlerts={}
local seen={}
for _,id in ipairs(cjson.decode(ARGV[5])) do
  if #nextAlerts>=100 then break end
  table.insert(nextAlerts,id)
  seen[id]=true
end
for _,id in ipairs(alerts) do
  if not drop[id] and not seen[id] and #nextAlerts<100 then table.insert(nextAlerts,id) end
end
for id in pairs(drop) do redis.call('DEL',KEYS[2]..id) end
for _,pair in ipairs(updates) do
  redis.call('SET',KEYS[2]..pair[1],pair[2],'PXAT',pair[3])
end
if #nextAlerts>0 then
  redis.call('SET',KEYS[3],cjson.encode(nextAlerts),'EX',7776000)
else redis.call('DEL',KEYS[3]) end
if ARGV[2]=='' then redis.call('DEL',KEYS[1])
else redis.call('SET',KEYS[1],ARGV[2],'EX',31536000) end
return 1`;

// Authorize and log a disclosure in the same Redis operation. Neither the
// personal timeline nor map coordinates are returned to the console.
const inspect = `
local result={}
local rows={}
local ids=cjson.decode(redis.call('GET',KEYS[1]) or '[]')
local entry=cjson.decode(ARGV[1])
for _,id in ipairs(ids) do
  if ARGV[2]=='' or ARGV[2]==id then
    local raw=redis.call('GET',KEYS[2]..id)
    if raw then
      local e=cjson.decode(raw)
      if e.risk>=40 then
        local out={id=e.id,at=e.at,account=e.account,service=e.service,kind=e.kind,risk=e.risk,ack=e.ack}
        if ARGV[2]~='' then
          entry.account=e.account
          out.device=e.device
          out.reasons=e.reasons
        end
        table.insert(rows,cjson.encode(out))
      end
    end
  end
end
if ARGV[2]~='' and #rows==0 then return {} end
local audit={ARGV[3]}
for _,id in ipairs(cjson.decode(redis.call('GET',KEYS[3]) or '[]')) do
  if #audit<250 then table.insert(audit,id)
  else redis.call('DEL',KEYS[4]..id) end
end
redis.call('SET',KEYS[4]..ARGV[3],cjson.encode(entry),'EX',7776000)
redis.call('SET',KEYS[3],cjson.encode(audit),'EX',7776000)
for _,id in ipairs(audit) do
  local record=redis.call('GET',KEYS[4]..id)
  if record then table.insert(result,record) end
end
return {rows,result,redis.call('GET',KEYS[5]) or 'null'}`;

// Match the current account in Redis. Neither another account's audit rows
// nor staff aliases should enter a personal response. A clear rotates alias.
const personalAccess = `
local raw=redis.call('GET',KEYS[1])
if not raw or cjson.decode(raw).alias~=ARGV[1] then return {} end
local result={}
for _,id in ipairs(cjson.decode(redis.call('GET',KEYS[2]) or '[]')) do
  local record=redis.call('GET',KEYS[3]..id)
  if record then
    local e=cjson.decode(record)
    if e.action=='review' and e.account==ARGV[1] then
      table.insert(result,cjson.encode({at=e.at,reason=e.reason}))
    end
  end
end
return result`;

// Each disclosure prepends a fresh random ID. Check the head and the reviewer
// in the same operation as deletion so a stale dialog never removes new rows.
const clearJournal = `
local ids=cjson.decode(redis.call('GET',KEYS[1]) or '[]')
if ids[1]~=ARGV[1] then return nil end
local latest=redis.call('GET',KEYS[2]..ids[1])
if not latest or cjson.decode(latest).actor~=ARGV[2] then return nil end
local keys={KEYS[1]}
local count=0
for _,id in ipairs(ids) do
  local key=KEYS[2]..id
  if redis.call('GET',key) then
    table.insert(keys,key)
    count=count+1
  end
end
local receipt=cjson.encode({actor=ARGV[2],at=tonumber(ARGV[3]),count=count})
redis.call('SET',KEYS[3],receipt,'EX',7776000)
redis.call('DEL',unpack(keys))
return receipt`;

const limit = `
local count=redis.call('INCR',KEYS[1])
if count==1 then redis.call('EXPIRE',KEYS[1],60) end
return count`;

export function footprintStore(redis, issuer) {
  const root = 'mango:portal:footprint:v1:' + hash(issuer) + ':';
  const event = root + 'event:';
  const alerts = root + 'alerts';
  const journalKeys = [root+'audit',root+'access:',root+'last-clear'];
  const reviewer = sub => hash('reviewer',issuer,sub).slice(0,16);
  const principal = sub => hash('footprint', issuer, sub);
  const key = sub => root + 'account:' + principal(sub);
  async function load(sub) {
    const [raw='', ...rows] = await redis.eval(read,{keys:[key(sub),event],arguments:[]});
    return {raw, state:raw ? JSON.parse(raw) : null, events:rows.map(row=>JSON.parse(row))};
  }
  async function edit(sub, mutate) {
    for (let attempt=0;attempt<5;attempt++) {
      const old = await load(sub);
      const before = new Map(old.events.map(e=>[e.id,JSON.stringify(e)]));
      const previousAlerts = new Set(old.events.filter(e=>e.risk>=40).map(e=>e.id));
      const days = old.state?.settings.days;
      const next = mutate(old.state,old.events);
      if (next===undefined) return old;
      const state = next?.state;
      const events = next?.events ?? [];
      const ids = new Set(events.map(e=>e.id));
      const changed = [], added = [];
      const remove = Object.fromEntries([...before.keys()].filter(id=>!ids.has(id)).map(id=>[id,true]));
      for (const e of events) {
        const raw = JSON.stringify(e);
        if (days!==state.settings.days || before.get(e.id)!==raw) {
          changed.push([e.id,raw,e.at+state.settings.days*day]);
        }
        if (e.risk>=40 && !previousAlerts.has(e.id)) added.push(e.id);
      }
      if (state) {state.ids=[...ids]; state.revision=nonce();}
      const done = await redis.eval(commit,{keys:[key(sub),event,alerts],arguments:[
        old.raw,state?JSON.stringify(state):'',JSON.stringify(changed),JSON.stringify(remove),JSON.stringify(added)
      ]});
      if (done===1) return {state,events};
    }
    throw Error('Footprint busy');
  }
  async function review(sub,id='',reason='') {
    const record = {actor:reviewer(sub),action:id?'review':'list',account:'',reason,at:Date.now()};
    const auditVersion=nonce();
    const [rows,log,receipt] = await redis.eval(inspect,{
      keys:[alerts,event,...journalKeys], arguments:[JSON.stringify(record),id,auditVersion]
    });
    if (!rows) return null;
    const data=rows.map(item=>JSON.parse(item)).sort((a,b)=>b.at-a.at);
    return {...(id?{alert:data[0]}:{alerts:data}),now:record.at,audit:log.map(item=>JSON.parse(item)),
      auditVersion,lastClear:JSON.parse(receipt)};
  }
  async function clearAudit(sub,version) {
    const receipt=await redis.eval(clearJournal,{
      keys:journalKeys, arguments:[version,reviewer(sub),String(Date.now())]
    });
    return receipt?JSON.parse(receipt):null;
  }
  async function access(sub,alias) {
    if (!alias) return [];
    const rows=await redis.eval(personalAccess,{
      keys:[key(sub),journalKeys[0],journalKeys[1]],arguments:[alias]
    });
    return rows.map(item=>JSON.parse(item));
  }
  async function allowed(sub,scope,cap) {
    const n = await redis.eval(limit,{keys:[root+'rate:'+scope+':'+principal(sub)],arguments:[]});
    return n<=cap;
  }
  return {load,edit,review,clearAudit,access,allowed,principal};
}
