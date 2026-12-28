import test from 'node:test';
import assert from 'node:assert/strict';
import { readManifest } from '../src/apk-manifest.js';
import { apkFixture } from './apk-fixture.js';
import * as manifestTools from '../src/apk-manifest.js';
import http from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../src/app-store.js';

function manifest(options) {
  const apk = apkFixture(options);
  const start = 30 + apk.readUInt16LE(26);
  return apk.subarray(start, start + apk.readUInt32LE(22));
}

test('APK inventory exposes target SDK and an explicit empty permission/link inventory', () => {
  const result = readManifest(manifest({ packageName: 'com.socialnet.mobile', versionCode: 7, versionName: '0.2.5' }));
  assert.equal(result.targetSdk, 26, 'Android defaults target SDK to min SDK when omitted');
  assert.deepEqual(result.permissions, []);
  assert.deepEqual(result.deepLinks, []);
});

test('APK inventory reads declared permissions and only browsable VIEW links', () => {
  const result = readManifest(manifest({
    targetSdk: 37, permissions: ['android.permission.CAMERA', 'android.permission.INTERNET', 'android.permission.CAMERA'],
    deepLinks: [{ scheme: 'socialnet', host: 'auth', pathPrefix: '/callback' }],
  }));
  assert.equal(result.targetSdk, 37);
  assert.deepEqual(result.permissions, ['android.permission.CAMERA', 'android.permission.INTERNET']);
  assert.deepEqual(result.deepLinks, [{ scheme: 'socialnet', host: 'auth', pathPrefix: '/callback' }]);
  const privateIntent = manifest({ deepLinks: [{ scheme: 'private' }] });
  const category = privateIntent.indexOf(Buffer.from('android.intent.category.BROWSABLE'));
  privateIntent[category + 'android.intent.category.'.length] = 'X'.charCodeAt(0);
  assert.deepEqual(readManifest(privateIntent).deepLinks, []);
});

test('selected fields from the archived SocialNet manifest round-trip through binary XML', async () => {
  const fixture = JSON.parse(await readFile(new URL('./fixtures/socialnet-0.2.5-inventory.json', import.meta.url), 'utf8'));
  const result = readManifest(manifest(fixture));
  for (const key of ['packageName', 'versionCode', 'versionName', 'minSdk', 'targetSdk', 'permissions', 'deepLinks']) {
    assert.deepEqual(result[key], fixture[key], key);
  }
});

test('release comparison describes permissions, links and SDK changes without inventing an old baseline', () => {
  const before = readManifest(manifest({ permissions: ['android.permission.INTERNET'], targetSdk: 35 }));
  const after = readManifest(manifest({ versionCode: 2, permissions: ['android.permission.CAMERA'], targetSdk: 37, deepLinks: [{ scheme: 'mango' }] }));
  const changes = manifestTools.compareManifests?.(before, after);
  assert.deepEqual(changes?.permissions, { added: ['android.permission.CAMERA'], removed: ['android.permission.INTERNET'] });
  assert.deepEqual(changes.deepLinks, { added: [{ scheme: 'mango' }], removed: [] });
  assert.deepEqual(changes.fields.targetSdk, { before: 35, after: 37 });
  assert.equal(manifestTools.compareManifests({ packageName: before.packageName, versionCode: 1 }, after).permissions, null);
  assert.equal(manifestTools.compareManifests(null, after).baselineAvailable, false);
});

test('all catalogue apps retain manifest differences and reject incompatible replacement packages', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'mango-regression-'));
  const origin = 'https://mango.test';
  const store = createStore({ directory, owners: new Set(['owner']), origin, scan: async () => {} });
  const server = http.createServer((req, res) => store.route(req, res, new URL(req.url, origin), { sub: 'owner', csrf: 'csrf' }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const metadata = { id: 'cloudbox', title: 'CloudBox', version: '', description: 'Release', published: true };
  const upload = options => fetch(endpoint + '/api/apps/admin/upload', { method: 'POST', headers: { Origin: origin, 'X-CSRF-Token': 'csrf', 'X-App-Metadata': encodeURIComponent(JSON.stringify(metadata)) }, body: apkFixture(options) });
  try {
    assert.equal((await upload({ versionCode: 1 })).status, 201);
    const updated = await upload({ versionCode: 2, permissions: ['android.permission.CAMERA'] });
    assert.equal(updated.status, 201);
    assert.deepEqual((await updated.json()).manifestChanges.permissions.added, ['android.permission.CAMERA']);
    assert.equal((await upload({ versionCode: 3, packageName: 'com.another.app' })).status, 400);
    assert.equal((await upload({ versionCode: 1 })).status, 409);
    const saved = JSON.parse(await readFile(join(directory, 'catalog.json'), 'utf8'));
    assert.equal(saved.apps[0].android.versionCode, 2);
    metadata.published = false;
    assert.equal((await upload({ versionCode: 1 })).status, 201, 'an older draft can be inspected');
    metadata.published = true;
    assert.equal((await upload({ versionCode: 1 })).status, 409, 'a draft must not reset the published version baseline');
    assert.equal((await upload({ versionCode: 2 })).status, 409, 'different bytes cannot reuse the published version after a draft');
    assert.equal((await upload({ versionCode: 2, permissions: ['android.permission.CAMERA'] })).status, 201, 'the identical published artifact remains valid');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  }
});
