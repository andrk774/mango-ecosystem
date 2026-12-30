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
      if(url==='https://demo.test/footprint')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="UTF-8"><main id="footprint" data-devices="https://demo.test/account/account-security/device-activity"></main><style>'+await resources('css')+'</style><script type="module">'+await resources('js')+'</script>'});
      if(url==='https://demo.test/api/footprint')return r.fulfill({json:{now:Date.now(),settings:{enabled,days:30,interests:true},
        events:enabled?[
          {kind:'permission',service:'socialnet',scopes:['profile','email','other'],at:Date.now()-29.5*86400000},
          {kind:'permission_revoked',service:'messenger',at:Date.now()-86400000},
          {kind:'permission',service:'cloudbox',scopes:['phone'],at:Date.now()-3*86400000},
          {kind:'permission_revoked',service:'socialnet',at:Date.now()-2*86400000},
        ]:[],
        topics:enabled?[{id:'messenger',label:'Общение',count:1}]:[],linked:true}});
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
    assert.match(await run('https://vk.ru/blank.php?rkn=1234567'),/Промежуточная страница VK/);
    assert.match(await run('tg://resolve?domain=test'),/Telegram/);
    assert.match(await run('https://example.invalid/?next=https://example.invalid/'),/петля/);
    const nested=await run('https://example.invalid/?url=https%3A%2F%2Fshop.invalid%2Fprivate-path');
    assert.match(nested,/shop\.invalid/);assert.doesNotMatch(nested,/private-path/);
    assert.match(await run('file:///example'),/Запуск приложений отключён/);
    await page.locator('#check-label').fill('mangoecosystem.ru');
    assert.match(await run('https://example.invalid/cart?v=3&utm_source=shop'),/различаются/);
    assert.equal(await page.locator('.address-result a[href*="invalid"]').count(),0);
    assert.equal(await page.locator('.address-result button').count(),0);
    await page.locator('#check-label').fill('');
    await run('https://example.invalid/cart?v=3&utm_source=shop');
    assert.equal(await page.locator('.address-result button').count(),1);
    // Compare decoded query keys but preserve the exact bytes, order and duplicates of other fields.
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:value=>window.copied=value}}));
    await run('https://example.invalid/cart?v=%2f&%75tm_sour%63e=shop&v=3&gclid=2&odd%=ok#order');
    await page.locator('.address-result button').click();
    assert.equal(await page.evaluate(()=>window.copied),'https://example.invalid/cart?v=%2f&v=3&odd%=ok#order');
    await run('https://example.invalid/cart?%75tm_source=shop&%74oken=example');
    assert.equal(await page.locator('.address-result button').count(),0);
    await input.fill('https://cloud.mangoecosystem.ru');
    assert.equal(await page.locator('.address-result').innerText(),'');
    await input.press('Escape');assert.equal(await input.inputValue(),'');
    await page.locator('details').first().locator('summary').click();
    assert(await page.locator('details[open] ol').isVisible());
    const byText=text=>page.getByRole('button',{name:text,exact:true}).click();
    await byText('Начать тренировку');
    for(const option of ['Открыть поддержку из приложения','Каналу «Север» · 80 ₽','Чтение одного файла по приглашению']){
      await byText(option);await byText('Дальше');
    }
    await byText('Оставить файл закрытым и запросить пересмотр');
    await byText('Оформить учебный пересмотр');
    await page.getByText(/Правильных ответов — 4 из 4/).waitFor();
    const [file]=await Promise.all([page.waitForEvent('download'),byText('Скачать памятку для родителей')]);
    assert.match(await readFile(await file.path(),'utf8'),/Не просите передавать вам пароль/);
    if(enabled){
      await page.evaluate(()=>location.hash='settings');
      await page.getByText('Проверка приватности',{exact:true}).waitFor();
      const filter=page.locator('#permission-category');
      assert.equal(await page.locator('.permission-view a').getAttribute('href'),'https://demo.test/account/applications');
      const cards=page.locator('.permission-card');
      assert.equal(await cards.count(),3);
      await filter.selectOption('email');
      assert.equal(await cards.count(),1);
      await cards.locator('summary').click();
      const old=await cards.innerText();
      assert.match(old,/SocialNet/);assert.match(old,/Доступ отозван/);
      assert.match(old,/могло сохранить/);
      assert.match(old,/Профиль, Электронная почта/);
      assert.doesNotMatch(old,/other|CloudBox|Телефон/);
      assert.equal(await cards.locator('li').count(),2);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await filter.selectOption('address');assert.equal(await cards.count(),0);
      await filter.selectOption('phone');assert.match(await cards.innerText(),/CloudBox/);
      await filter.selectOption('');
      await cards.first().locator('summary').click();
      assert.match(await cards.first().innerText(),/нет сведений о составе/);
      assert.match(await page.locator('body').innerText(),/В течение суток/);
      await page.locator('#retention').selectOption('7');
      await page.getByText(/Будет удалено записей — 1/).waitFor();
      await byText('Убрать');
      await page.getByText(/Убрать интерес/).waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#fp-screen').click();
      await page.getByText('Кто видит данные').waitFor();
      assert.doesNotMatch(await page.locator('body').innerText(),/SocialNet|Общение|Разрешён доступ|В течение суток/);
      assert.equal(await page.locator('#retention').count(),0);
    }
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
    console.log('PASS',width,enabled);
    await page.close();
  }
} finally {await browser.close()}
