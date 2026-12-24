// Smoke-test an explicitly configured local deployment. Never submit credentials.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const origin=new URL(process.env.DOCS_URL||'https://cloud.mango.localhost');
 if(!['localhost','127.0.0.1','[::1]','cloud.mango.localhost'].includes(origin.hostname)||origin.username||origin.password||!['https:','http:'].includes(origin.protocol))throw Error('DOCS_URL must be a local Mango instance');
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||undefined});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(9000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin.origin?r.continue():r.abort());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const status=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/status');
  status.catch(()=>{});
  const response=await page.goto(origin.origin+'/docs/');
  assert(response.ok());assert((await status).ok());
  await page.locator('.login-card,.shell').first().waitFor();
  const auth=await (await status).json();
  if(auth.mango_id&&!auth.logged_in)await page.locator('a[href^="/api/auth/oidc/mango/"]').waitFor();
  assert.deepEqual(errors,[]);console.log('Docs server and authentication screen OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
