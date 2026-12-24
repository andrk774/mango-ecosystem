const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 try{
  for(const width of [390,1366]){
   const page=await browser.newPage({viewport:{width,height:820},offline:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   let signed=false;
   await page.route('**/*',route=>{
    const {origin,pathname:p}=new URL(route.request().url());
    if(origin!=='https://docs.invalid')return route.abort();
    if(/^\/docs\/(index\.html|docs\.css|common\.js|library\.js)?$/.test(p))
     return route.fulfill({path:path.join(__dirname,'../web/static',p==='/docs/'?'docs/index.html':p)});
    const response={'/api/auth/status':{logged_in:signed,mango_id:true,password_login:false},
      '/api/me':{user:{username:'demo'}},'/api/docs/status':{enabled:true},
      '/api/files':{items:[{id:'synthetic',name:'Лаборатория.docx',size:400,updated_at:'2026-12-01T00:00:00Z'}]}}[p];
    if(!response){errors.push(p);return route.abort()}
    return route.fulfill({json:response});
   });
   page.setDefaultTimeout(6000);
   await page.goto('https://docs.invalid/docs/');
   assert.equal(await page.locator('a[href^="/api/auth/oidc/mango/"]').getAttribute('href'),'/api/auth/oidc/mango/start?return_to=%2Fdocs%2F');
   signed=true;await page.reload();
   const file=page.getByText('Лаборатория.docx',{exact:true}).first();
   await file.waitFor();await page.locator('[type=search]').fill('нет такого файла');await file.waitFor({state:'hidden'});
   await page.locator('[type=search]').fill('лаб');await file.waitFor();assert.deepEqual(errors,[]);
   await page.close();console.log('Mango Docs offline UI OK',width);
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
