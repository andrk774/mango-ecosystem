import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewAction} from './action-review.mjs';

function fixture() {
  const values = new Map();
  const redis = {
    async set(key, value, options) {
      assert.deepEqual(options,{EX:120});
      values.set(key, value);
      return 'OK';
    },
    async eval(script, {keys:[key], arguments:[value]}) {
      if (values.get(key) !== value) return 0;
      values.delete(key);
      return 1;
    },
  };
  const ctx = {redis, session:'session-1', owner:'user-1',
    input:{op:'review', request:'ref-1', consent:true, binding:'config-1', receiver:'receiver-1'},
    target:{kind:'device', name:'My receiver', origin:'Local receiver'},
    payload:{request:'ref-1', scenario:64, data:{label:'private contents'}},
    hash:'payload-digest', title:'Volume'};
  const execute = (token, changes={}) => reviewAction({
    ...ctx, input:{...ctx.input, op:'dispatch', review:token}, ...changes
  });
  return {ctx, execute, values};
}

test('review binds the active account, session, destination, content and receiver', async () => {
  const {ctx, execute, values} = fixture();
  const {token,data} = await reviewAction(ctx);
  assert.deepEqual(data,ctx.payload.data);
  const cached = JSON.stringify([...values]);
  for (const x of [token,ctx.session,ctx.owner,ctx.input.receiver,data.label]) assert.ok(!cached.includes(x));
  for (const changes of [
    {session:'session-2'}, {owner:'user-2'}, {title:'Other action'},
    {payload:{...ctx.payload,data:{label:'changed'}}}, {hash:'other'},
    {target:{...ctx.target,origin:'another receiver'}},
    {input:{...ctx.input, op:'dispatch',review:token,receiver:'receiver-2'}},
    {input:{...ctx.input, op:'dispatch',review:token,binding:'config-2'}}
  ]) await assert.rejects(execute(token, changes), {status:409});
  await assert.rejects(execute(token,{session:''}), {status:403});
  assert.equal(await execute(token), null);
  await assert.rejects(execute(token), {status:409});
});

test('replaced and expired reviews never authorize a new operation', async () => {
  const {ctx, execute, values} = fixture();
  const before=await reviewAction(ctx);
  const after=await reviewAction(ctx);
  await assert.rejects(execute(before.token), {status:409});
  values.clear();
  await assert.rejects(execute(after.token), {status:409});
});

test('only one concurrent consumer is accepted', async () => {
  const {ctx,execute}=fixture();
  const {token}=await reviewAction(ctx);
  const outcomes=await Promise.allSettled([execute(token),execute(token)]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(outcomes.find(r=>r.status==='rejected').reason.status,409);
});
