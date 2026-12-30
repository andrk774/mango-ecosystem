import test from 'node:test'
import assert from 'node:assert/strict'
import limits from '../tools/live/limits.cjs'

test('workspace keys are canonical and unique',()=>{
  const parse=q=>limits.workspace(new URL('https://example.test/work/live?'+q))
  for(const query of ['','space=0','space=03','space=1.0','space=1&space=2','space=1e2','space=-1','space=12345678901234'])
    assert.equal(parse(query),null)
  assert.equal(parse('space=33'),33)
})

test('handshakes remain bounded through cancellation and out-of-order completion',()=>{
  const pool=limits.capacity({handshakes:2,connections:2})
  const a=pool.begin(),b=pool.begin()
  assert.equal(pool.begin(),null)
  b.release()
  b.release()
  assert.equal(b.confirm('b',1),false)
  const c=pool.begin()
  assert(c.confirm('c',1))
  assert(a.confirm('a',1))
  assert.equal(pool.begin(),null)
  a.release()
  assert(pool.begin())
  assert.equal(pool.begin(),null)
})

test('room and account limits are independent and free on close',()=>{
  const pool=limits.capacity({spaces:1,perMember:1,perSpace:2})
  const a=pool.begin()
  assert(a.confirm('a',1))
  assert.equal(pool.begin().confirm('a',1),false)
  assert.equal(pool.begin().confirm('b',2),false)
  const b=pool.begin()
  assert(b.confirm('b',1))
  assert.equal(pool.begin().confirm('c',1),false)
  b.release()
  a.release()
  assert(pool.begin().confirm('b',2))
})
