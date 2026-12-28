import assert from 'node:assert/strict';
import { launchBrowser } from './chromium.mjs';
import { storeAdminPage } from '../src/app-store-view.js';

const browser = await launchBrowser();
try {
  const page = await browser.newPage();
  await page.setContent(storeAdminPage('test').replace(/<script[^>]*>\s*<\/script>/g, ''));
  await page.evaluate(() => {
    window.fetch = async () => ({ ok: true, json: async () => ({ enabled: true, apps: [{
      id: 'demo', title: 'Demo', version: '2', size: 100, sha256: 'test', published: true,
      android: { packageName: 'com.example.demo', versionCode: 2, minSdk: 26, targetSdk: 37, channel: 'release', permissions: ['camera'] },
      manifestChanges: { baselineAvailable: true, fields: { targetSdk: { before: 35, after: 37 } }, permissions: { added: ['<img src=x onerror="window.injected=1">'], removed: [] }, deepLinks: { added: [{ scheme: 'demo' }], removed: [] } },
    }] }) });
  });
  await page.addScriptTag({ path: 'public/store-admin.js' });
  await page.getByText('Разрешения и изменения APK').click();
  assert.match(await page.locator('#admin-app-list').innerText(), /targetSdk: 35 → 37/);
  assert.match(await page.locator('#admin-app-list').innerText(), /Ссылки запуска · добавлено/);
  assert.equal(await page.locator('#admin-app-list img').count(), 0);
  assert.equal(await page.evaluate(() => window.injected), undefined);
  await page.locator('.mp-catalog button').click();
  assert.equal(await page.locator('#app-choice').inputValue(), 'demo');
  assert.equal(await page.locator('input[name=title]').inputValue(), 'Demo');
  console.log('PASS: owner release card displays inventory/differences as text; injected HTML stays inert');
} finally { await browser.close(); }
