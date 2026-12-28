const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const input=path.resolve(process.argv[2] || path.join(__dirname,'../public'));
const file=ext=>fs.existsSync(input)&&fs.statSync(input).isDirectory()?path.join(input,'footprint.'+ext):input.replace(/\.(js|css)$/,'')+'.'+ext;
const js=fs.readFileSync(file('js'),'utf8'),css=fs.readFileSync(file('css'),'utf8');
const {execFileSync}=require('node:child_process');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
 try{
 for(const width of [320,1024]){
  const page=await browser.newPage({viewport:{width,height:810},colorScheme:width<600?'dark':'light'});
  page.setDefaultTimeout(5000);
  const now=Date.now(),errors=[];
  const info={settings:{enabled:true,location:false,interests:false,days:30},now,linked:true,
    events:['permission','password','login'].map((kind,k)=>({id:'id'+k,at:now-k*1000,kind,service:'socialnet',risk:0,
     device:' =2+2',scopes:k?[]:['email','profile','secret']})),
    access:[{at:now,reason:'support'}],topics:[]};
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>{
    const p=new URL(r.request().url()).pathname;
    if(p==='/footprint')return r.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/footprint.css"><main id="footprint"></main><script type="module" src="/footprint.js"></script></html>'});
    if(p==='/footprint.js')return r.fulfill({contentType:'text/javascript',body:js});
    if(p==='/footprint.css')return r.fulfill({contentType:'text/css',body:css});
    if(p==='/api/footprint'||p==='/api/footprint/export')return r.fulfill({json:info});
    return r.abort();
  });
  await page.goto('https://fixture.test/footprint#history');
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  await click('Приложения и права');
  assert.equal(await page.locator('.record').count(),2);
  assert.doesNotMatch(await page.locator('.timeline').innerText(),/secret/);
  assert.match(await page.locator('.trail-scopes').innerText(),/Электронная почта/);
  assert.match(await page.locator('.access-row').innerText(),/Обращение в поддержку/);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await click('Аккаунт');
  assert.match(await page.locator('.record').innerText(),/Изменён пароль/);
  await page.locator('nav a[href="#settings"]').click();
  const download=page.waitForEvent('download');
  await click('ZIP');
  const file=await download;
  assert.equal(file.suggestedFilename(),'mango-footprint.zip');
  execFileSync('python3',['-c',`
import csv,io,sys,json,zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
 assert archive.testzip() is None
 assert json.loads(archive.read('history.json'))['events'][1]['kind']=='password'
 rows=list(csv.reader(io.StringIO(archive.read('history.csv').decode('utf-8-sig'))))
 assert ['events.0','device',"' =2+2"] in rows
`,await file.path()]);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS Mango activity filters, review log, archive and CSV',width);
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
