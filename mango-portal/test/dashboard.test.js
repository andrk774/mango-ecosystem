import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOps,overviewData} from '../src/ops-history.js';
import {adminDocument,adminOverview,adminMount} from '../src/admin-console.js';
const at='2026-12-14T12:00:00Z', now=Date.parse(at);
const status={checkedAt:at,checks:{
 api:{ok:true,title:'API',ms:17.8,detail:'internal'},
 mail:{ok:false},backup:{ok:false,incident:true}
},incidents:[{at,title:'API',event:'Восстановление',detail:'internal'},{at:'2026-12-13T11:59:59Z',title:'Архив'}]};
test('Сводка показывает только свежие показатели и различает проверку и сбой',()=>{
 const data=overviewData(status,now);
 assert.deepEqual(data.checks,[{name:'API',state:'up',ms:18},{name:'mail',state:'pending',ms:null},{name:'backup',state:'down',ms:null}]);
 assert.equal(data.events.length,2);
 assert.doesNotMatch(JSON.stringify(data),/internal/);
 for(const time of [now-61000,now+180001])assert.deepEqual(overviewData(status,time).checks,[]);
 assert.deepEqual(overviewData({},now),{checkedAt:null,checks:[],events:[]});
});
test('Для сводки действуют доступ к мониторингу и граница очистки истории',async()=>{
 const route=consoleMode=>createOps({redis:{get:async()=>JSON.stringify({at:'2026-12-14T11:00:00Z'})},
  owners:new Set(['owner']),consoleMode,now:()=>new Date(at),readStatus:()=>status});
 const url=new URL('https://id.example/ops/dashboard');
 const req={method:'GET'},res={writeHead(code,headers){this.code=code;this.headers=headers},end(text){this.text=text}};
 assert.equal(await route(false)(req,res,url,{sub:'owner'}),false);
 for(const [session,code] of [[null,401],[{sub:'user'},403],[{sub:'owner'},200]]){
  await route(true)(req,res,url,session);assert.equal(res.code,code);
  if(code!==200)assert.equal(res.text,'');
 }
 assert.equal(res.headers['Cache-Control'],'no-store');
 assert.deepEqual(JSON.parse(res.text).events.map(x=>x.name),['API']);
});
test('Пути темы и ссылок используют префикс консоли ровно один раз',()=>{
 const html=adminDocument(adminOverview(),'/');
 for(const file of ['/dashboard.js','/dashboard.css','/admin/apps','/ops'])assert.ok(html.includes(adminMount+file));
 assert.ok(!html.includes(adminMount+adminMount));
});
