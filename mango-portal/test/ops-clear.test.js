import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createOps,visibleHistory} from '../src/ops-history.js';
import {adminDocument} from '../src/admin-console.js';
import {opsPage} from '../src/ops-view.js';
const before='2026-12-03T10:00:00.000Z',after='2026-12-03T10:01:00.000Z';
test('clearing only removes historical panel entries, keeping health and new events',()=>{const data={checks:{api:{ok:false}},incidents:[{at:before},{at:after}]};const r=visibleHistory(data,{at:before});assert.deepEqual(r.checks,data.checks);assert.deepEqual(r.incidents,[{at:after}]);assert.equal(data.incidents.length,2)});
test('button and confirmation use the mounted admin URL',()=>{const html=adminDocument(opsPage({incidents:[]}),'/ops');assert.match(html,/href="\/admin\/mango-ecosystem\/console\/mango\/ops\/clear"/);assert.match(html,/Очистить журнал/);assert.match(html,/\/mango\/ops\.css/)});
test('route requires owner, Origin, CSRF, explicit confirmation; persists clear boundary',async()=>{
 const saved=new Map(),audit=[];const redis={get:async k=>saved.get(k),multi(){const ops=[];return {set(k,v){ops.push(()=>saved.set(k,v));return this},lPush(k,v){ops.push(()=>audit.push(v));return this},lTrim(){return this},async exec(){ops.forEach(f=>f())}}}};
 const handler=createOps({redis,owners:new Set(['owner']),origin:'https://id.example.test',readStatus:async()=>({incidents:[{at:before}],checks:{api:{ok:true}}}),now:()=>new Date(before)});
 async function request(method,path,session,form='',origin='https://id.example.test'){const req=Readable.from([form]);Object.assign(req,{method,headers:{origin}});const res={code:0,text:'',headers:{},setHeader(k,v){this.headers[k]=v},writeHead(code,h){this.code=code;Object.assign(this.headers,h)},end(text=''){this.text=text}};await handler(req,res,new URL(path,'https://id.example.test'),session);return res}
 const owner={sub:'owner',csrf:'trusted-token'};assert.equal((await request('GET','/ops',null)).code,303);assert.equal((await request('GET','/ops',{sub:'other'})).code,403);
 assert.equal((await request('POST','/ops/clear',owner,'csrf=wrong&confirm=clear-ops')).code,403);assert.equal((await request('POST','/ops/clear',owner,'csrf=trusted-token&confirm=clear-ops','https://evil.test')).code,403);assert.equal((await request('POST','/ops/clear',owner,'csrf=trusted-token')).code,403);assert.equal(saved.size,0);
 const confirmation=await request('GET','/ops/clear',owner);assert.match(confirmation.text,/name="csrf" value="trusted-token"/);assert.match(confirmation.text,/Текущие состояния/);assert.equal(saved.size,0);
 const result=await request('POST','/ops/clear',owner,'csrf=trusted-token&confirm=clear-ops');assert.equal(result.code,303);assert.equal(audit.length,1);assert.match((await request('GET','/ops',owner)).text,/0 событий/);assert.match((await request('GET','/ops',owner)).text,/Журнал панели очищен/);
});
