import { readFile, writeFile } from 'node:fs/promises';
import { inspectApk } from '../src/app-store.js';
import { compareManifests } from '../src/apk-manifest.js';

const [beforePath, afterPath, outputPath, ...extra] = process.argv.slice(2);
if (!beforePath || !afterPath || extra.length) {
  console.error('Usage: npm run apk:compare -- before.apk after.apk [report.json]');
  process.exitCode = 2;
} else {
  try {
    const load = async path => path.toLowerCase().endsWith('.json')
      ? JSON.parse(await readFile(path, 'utf8')) : inspectApk(path, { details: true });
    const [before, after] = await Promise.all([load(beforePath), load(afterPath)]);
    for (const manifest of [before, after]) {
      if (!manifest || typeof manifest.packageName !== 'string' || !/^\w+(\.\w+)+$/.test(manifest.packageName) || !Number.isSafeInteger(manifest.versionCode) || manifest.versionCode < 1) {
        throw Error('Invalid APK inventory: packageName and a positive versionCode are required.');
      }
    }
    const report = { before, after, changes: compareManifests(before, after) };
    const result = JSON.stringify(report, null, 2) + '\n';
    if (outputPath) await writeFile(outputPath, result, { flag: 'wx' });
    else process.stdout.write(result);
    if (before.packageName !== after.packageName || after.versionCode <= before.versionCode) {
      console.error('Review required: package changed or versionCode did not increase.');
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
