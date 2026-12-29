// Standalone Chromium regression. Use simulated account data, block the network.
import {chromium} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const resources = name=>readFile(new URL('../public/footprint.'+name,import.meta.url),'utf8');
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
try{
  for(const [width,enabled] of [[320,false],[390,true],[1280,true]]){
    const page=await browser.newPage({viewport:{width,height:820},colorScheme:width===390?'dark':'light'});
    const errors=[],requests=[];
    page.setDefaultTimeout(4000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async r=>{
      const url=r.request().url();
      if(url==='https://demo.test/favicon.svg')return r.fulfill({status:204});
      if(url==='https://demo.test/footprint')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="UTF-8"><main id="footprint" data-devices="https://demo.test/account"></main><style>'+await resources('css')+'</style><script type="module">'+await resources('js')+'</script>'});
      if(url==='https://demo.test/api/footprint')return r.fulfill({json:{now:Date.now(),settings:{enabled,days:30},events:[],linked:true}});
      requests.push(url);return r.abort();
    });
    await page.goto('https://demo.test/footprint#antifraud');
    const input=page.locator('#check-url');
    const run=async address=>{
      await input.fill(address);
      await input.press('Enter');
      return page.locator('.address-result').innerText();
    };
    assert.match(await run('https://social.mangoecosystem.ru/videos'),/Домен есть/);
    assert.match(await run('https://mangoecosystem.ru.invalid/path'),/не совпадает/);
    assert.match(await run('https://mangoecosystem.ru@demo.invalid/hidden?code=hidden'),/после этого знака/);
    assert.doesNotMatch(await page.locator('.address-result').innerText(),/hidden/);
    assert.match(await run('http://192.0.2.4/cart'),/IP-адрес/);
    assert.match(await run('https://тест.invalid/'),/xn--/);
    assert.match(await run('tel:+70000000000'),/Вызов номера/);
    assert.match(await run('file:///example'),/Запуск приложений отключён/);
    await page.locator('#check-label').fill('mangoecosystem.ru');
    assert.match(await run('https://example.invalid/cart?v=3&utm_source=shop'),/различаются/);
    assert.equal(await page.locator('.address-result a[href*="invalid"]').count(),0);
    assert.equal(await page.locator('.address-result button').count(),1);
    await input.fill('https://cloud.mangoecosystem.ru');
    assert.equal(await page.locator('.address-result').innerText(),'');
    await input.press('Escape');assert.equal(await input.inputValue(),'');
    await page.locator('details').first().locator('summary').click();
    assert(await page.locator('details[open] ol').isVisible());
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log('PASS',width,enabled);
    await page.close();
  }
} finally {await browser.close()}
