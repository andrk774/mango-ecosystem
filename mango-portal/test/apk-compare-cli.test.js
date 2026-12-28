import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test('local APK comparison distinguishes upgrades, stale versions and malformed input', async () => {
  const root = await mkdtemp(join(tmpdir(), 'mango-apk-compare-'));
  const before = join(root, 'before.json'), after = join(root, 'after.json');
  const inventory = { packageName: 'com.socialnet.mobile', versionCode: 1, permissions: [], deepLinks: [] };
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../tools/compare-apk.mjs', import.meta.url)), before, after], { encoding: 'utf8' });
  try {
    await writeFile(before, JSON.stringify(inventory));
    await writeFile(after, JSON.stringify({ ...inventory, versionCode: 2, permissions: ['android.permission.CAMERA'] }));
    let result = run();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout).changes.permissions.added, ['android.permission.CAMERA']);
    await writeFile(after, JSON.stringify(inventory));
    assert.equal(run().status, 1);
    await writeFile(after, '{}');
    result = run();
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Invalid APK inventory/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
