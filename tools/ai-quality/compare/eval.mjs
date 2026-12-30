// Expose neither application prompts nor SDK credentials to Promptfoo's reports.
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';

const [profileArg, ...models] = process.argv.slice(2);
const offline = models.length === 0;
if (!profileArg || (!offline && (models.length !== 2 || new Set(models).size !== 2 ||
    !models.every(value => /^(openai|anthropic):[\w./-]{1,100}$/.test(value))))) {
  throw new Error('Specify PROFILE and optionally two distinct provider:model pairs');
}
const profile = resolve(profileArg);
const env = {...process.env};
for (const key of ['OPENAI_API_KEY','ANTHROPIC_API_KEY','MANGO_AI_PROXY','MANGO_AI_BASE_URL']) delete process.env[key];
process.env.PROMPTFOO_DISABLE_TELEMETRY='1';
process.env.PROMPTFOO_DISABLE_UPDATE='1';
process.env.PROMPTFOO_DISABLE_SHARING='1';
const adapter = fileURLToPath(new URL('./adapter.py', import.meta.url));
function run(...args) {
  return execFileSync(env.PYTHON || 'python3', ['-B', adapter, profile, ...args], {
    env, timeout:60000, stdio:['ignore','pipe','pipe'], encoding:'utf8',maxBuffer:1024
  }).trim();
}
const count = Math.min(Number(run()), 10);
assert(Number.isInteger(count) && count>0);
const engines = offline ? ['fixture:correct','fixture:wrong'] : models;
const {evaluate} = await import('promptfoo');
const seen = new Set();
const result = await evaluate({
  description:'Mango synthetic JSON comparisons',
  prompts:['{{sample}}'], writeLatestResults:false, sharing:false,
  providers:engines.map(engine=>({
    id:()=>engine,
    async callApi(sample) {
      // Use only a bounded numeric index. Profile text never enters template evaluation.
      const key=engine+'#'+sample;
      if (!/^\d$/.test(sample) || seen.has(key)) return {error:'Invalid or repeated sample'};
      seen.add(key);
      try { return {output:run(sample,engine)}; }
      catch { return {error:'Mango adapter failed'}; }
    }
  })),
  tests:Array.from({length:count},(_,i)=>({vars:{sample:String(i)},assert:[{type:'equals',value:'pass'}]}))
}, {maxConcurrency:1,cache:false,showProgressBar:false});
const results=await result.getResults();
assert.equal(seen.size,count*2);
assert.equal(results.length,count*2);
const summary=engines.map(engine=>{
  const rows=results.filter(r=>r.provider.id===engine);
  assert.equal(rows.length,count);
  assert(rows.every(r=>!r.response?.error && ['pass','fail'].includes(r.response?.output)), 'Adapter failed');
  const passed=rows.filter(r=>r.success).length;
  return {engine,passed,total:count,failed:rows.filter(r=>!r.success).map(r=>r.testIdx+1)};
});
console.log(JSON.stringify({offline,summary}));
if (offline) assert.deepEqual(summary.map(r=>r.passed),[count,0]);
else if (summary.some(r=>r.passed!==count)) process.exitCode=1;
