import { randomUUID, createHash } from 'node:crypto';

const consume = `
  if redis.call("get",KEYS[1]) ~= ARGV[1] then return 0 end
  return redis.call("del",KEYS[1])
`;
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function requireValue(value, status = 409) {
  if (!value) throw Object.assign(new Error('Action review required'), { status });
}

// This step stores a fingerprint only. The caller must rebuild the command from
// current permissions and destination configuration on every request.
export async function reviewAction({redis, session, owner, input, target, payload, hash, title}) {
  requireValue(typeof session === 'string' && session && typeof owner === 'string' && owner, 403);
  requireValue(input.consent === true && payload.request === input.request, 403);
  const receiver = target.kind === 'device' ? input.receiver : '';
  if (target.kind === 'device') requireValue(typeof receiver === 'string' && receiver);
  const key = 'mango:studio:review:' + digest([owner, session, payload.request]);
  const signature = token => digest([token, hash, title, input.binding, payload,
    target.kind, target.origin, target.name, receiver]);
  if (input.op === 'review') {
    const token = randomUUID();
    // A fresh review of the same request supersedes any previous choice.
    requireValue(await redis.set(key, signature(token), { EX: 120 }), 503);
    return {token, title, name: target.name, origin: target.origin, receiver, data: payload.data};
  }
  requireValue(input.op === 'dispatch' && typeof input.review === 'string' && input.review.length === 36);
  const accepted = await redis.eval(consume, {keys: [key], arguments: [signature(input.review)]});
  requireValue(accepted === 1);
  return null;
}
