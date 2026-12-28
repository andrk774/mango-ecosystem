import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rmdir, unlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFootprintIdentity} from '../src/footprint-identity.js';

const issuer = 'https://id.example.test/auth/realms/mango';
const sub = 'test-person';
const time = 1800000000000;
const secret = 'synthetic-placeholder-for-unit-tests';
const event = {type: 'LOGIN', clientId: 'socialnet-web', userId: sub, time, realmId: 'mango'};
const token = () => Response.json({access_token: 'fixture-token', token_type: 'Bearer', expires_in: 60});
const unavailable = {message: 'identity_events_unavailable'};

async function settings(t) {
  const dir = await mkdtemp(join(tmpdir(), 'footprint-'));
  const file = join(dir, 'client');
  await writeFile(file, secret + '\n', {mode: 0o600});
  t.after(async () => { await unlink(file); await rmdir(dir); });
  return {MANGO_FOOTPRINT_EVENT_CLIENT: 'event-viewer', MANGO_FOOTPRINT_EVENT_SECRET_FILE: file};
}

test('identity importer is optional and rejects unsafe issuers, configuration and time bounds before sending', async t => {
  const env = await settings(t);
  let calls = 0;
  const options = {env, issuer, send: async () => { calls++; throw Error(); }, now: () => time};
  assert.equal(createFootprintIdentity({...options, env: {}}), null);
  for (const url of ['http://id.test/realms/mango', 'https://a:b@id.test/realms/mango', issuer + '?x=1',
    issuer + '#fragment', issuer + '/extra', 'https://id.test//other/realms/mango', 'https://id.test/realms/%2Ftarget']) {
    await assert.rejects(createFootprintIdentity({...options, issuer: url})(sub, 1), unavailable);
  }
  for (const invalid of [{MANGO_FOOTPRINT_EVENT_CLIENT: 'only-client'},
    {...env, MANGO_FOOTPRINT_EVENT_SECRET_FILE: 'relative'}, {...env, MANGO_FOOTPRINT_REALM_ID: '../bad'}]) {
    await assert.rejects(createFootprintIdentity({...options, env: invalid})(sub, 1), unavailable);
  }
  const read = createFootprintIdentity(options);
  for (const args of [['', time], [' space ', time], ['other\0user', time], [sub, -1], [sub, time + 1],
    [sub, '0'], [sub, NaN], [sub, undefined]]) await assert.rejects(read(...args), unavailable);
  assert.equal(calls, 0);
});

test('only the five allowed services and exact signed-in subject are returned without raw event data', async t => {
  const rows = [
    {...event, id: 'fixture-id', details: {username: 'private'}, ipAddress: '192.0.2.7', sessionId: 'secret-session'},
    {...event, id: 'fixture-id'},
    {...event, time: time - 1, clientId: 'mango-messenger-web', type: 'LOGOUT'},
    {...event, time: time - 2, clientId: 'cloudbox-web'},
    {...event, time: time - 3, clientId: 'account-console', type: 'LOGIN_ERROR'},
    {...event, time: time - 4, clientId: 'account', realmId: undefined, realmName: 'mango'},
    {...event, time: time - 5, clientId: 'mango-portal', type: 'LOGIN_ERROR'},
    {...event, userId: 'other'}, {...event, userId: undefined, details: {username: sub}},
    {...event, time: time + 1}, {...event, time: time - 6}, {...event, time: String(time)},
    {...event, clientId: 'mango-portal'}, {...event, clientId: 'mango-portal', type: 'LOGOUT'},
    {...event, clientId: 'partner'}, {...event, type: 'REGISTER'}, null,
  ];
  const calls = [];
  const send = async (url, options) => {
    calls.push({url, options});
    return options.method === 'POST' ? token() : Response.json(rows.slice().reverse());
  };
  const read = createFootprintIdentity({issuer, env: await settings(t), send, now: () => time});
  const result = await read(sub, time - 5);
  assert.equal(result.truncated, false);
  assert.deepEqual(result.events.map(e => [e.service, e.kind, e.at]), [
    ['socialnet', 'login', time], ['messenger', 'logout', time - 1], ['cloudbox', 'login', time - 2],
    ['id', 'failed', time - 3], ['id', 'login', time - 4], ['portal', 'failed', time - 5],
  ]);
  for (const row of result.events) {
    assert.deepEqual(Object.keys(row).sort(), ['at', 'id', 'kind', 'service']);
    assert.match(row.id, /^[a-f0-9]{64}$/);
  }
  assert.doesNotMatch(JSON.stringify(result), /test-person|private|fixture|secret|192\.0\.2\.7/);
  assert.deepEqual(await read(sub, time - 5), result);
  assert.equal(calls.length, 3);
  const [auth, history] = calls;
  assert.equal(auth.url.href, issuer + '/protocol/openid-connect/token');
  assert.equal(auth.options.body.get('grant_type'), 'client_credentials');
  assert.equal(auth.options.body.get('client_secret'), secret);
  assert.equal(history.options.method, 'GET');
  assert.equal(history.url.pathname, '/auth/admin/realms/mango/events');
  assert.equal(history.url.searchParams.get('user'), sub);
  assert.equal(history.url.searchParams.get('dateFrom'), String(time - 5));
  assert.equal(history.url.searchParams.get('dateTo'), String(time));
  assert.deepEqual(history.url.searchParams.getAll('type'), ['LOGIN', 'LOGIN_ERROR', 'LOGOUT']);
  assert.equal(history.options.headers.authorization, 'Bearer fixture-token');
  for (const {url, options} of calls) {
    assert.equal(url.origin, new URL(issuer).origin);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.ok(!url.href.includes(secret) && !url.href.includes('fixture-token'));
  }
});

test('an unconfirmed realm never contributes events and marks coverage as partial', async t => {
  const env = {...await settings(t), MANGO_FOOTPRINT_REALM_ID: 'realm-uuid'};
  const rows = [
    {...event, realmId: 'realm-uuid', realmName: 'mango'},
    {...event, realmId: 'other', realmName: 'mango', id: 'wrong-id'},
    {...event, realmId: 'realm-uuid', realmName: 'other', id: 'wrong-name'},
    {...event, realmId: undefined, id: 'no-realm'},
  ];
  const send = async (_, options) => options.method === 'POST' ? token() : Response.json(rows);
  const read = createFootprintIdentity({issuer, env, send, now: () => time});
  const result = await read(sub, time);
  assert.equal(result.truncated, true);
  assert.equal(result.events.length, 1);
  rows.splice(1);
  assert.equal((await read(sub, time)).truncated, false);
});

test('pagination is bounded and overlapping pages cannot duplicate an event', async t => {
  const offsets = [];
  let short = false;
  const send = async (url, options) => {
    if (options.method === 'POST') return token();
    const first = Number(url.searchParams.get('first'));
    const max = Number(url.searchParams.get('max'));
    offsets.push(first);
    if (short && first === max) return Response.json([{...event, id: 'row-0'}, {...event, id: 'extra'}]);
    return Response.json(Array.from({length: max}, (_, i) => ({...event, id: 'row-' + (first + i)})));
  };
  const read = createFootprintIdentity({issuer, env: await settings(t), send, now: () => time});
  const full = await read(sub, time);
  assert.equal(full.events.length, 500);
  assert.equal(full.truncated, true);
  assert.deepEqual(offsets, [0, 100, 200, 300, 400]);
  short = true;
  const partial = await read(sub, time);
  assert.equal(partial.events.length, 101);
  assert.equal(partial.truncated, false);
});

test('concurrent users share only the short-lived token, revoked credentials are not cached', async t => {
  let tokens = 0, clock = time, status = 200;
  const send = async (url, options) => {
    if (options.method === 'POST') { tokens++; return token(); }
    const userId = url.searchParams.get('user');
    return Response.json([{...event, id: 'same-id', userId}], {status});
  };
  const read = createFootprintIdentity({issuer, env: await settings(t), send, now: () => clock});
  const [a, b] = await Promise.all([read(sub, 0), read('another', 0)]);
  assert.equal(tokens, 1);
  assert.notEqual(a.events[0].id, b.events[0].id);
  clock += 60000;
  await read(sub, 0);
  assert.equal(tokens, 2);
  status = 401;
  await assert.rejects(read(sub, 0), unavailable);
  status = 200;
  await read(sub, 0);
  assert.equal(tokens, 3);
});

test('provider failures, unexpected payloads and malformed tokens never expose upstream content', async t => {
  const env = await settings(t);
  for (const stage of ['GET', 'POST']) {
    for (const failure of [
      () => { throw Error(secret); },
      () => Response.json({message: secret}, {status: 403}),
      () => Response.json({message: secret}, {status: 429}),
      () => Response.redirect('https://other.example.test/'),
      () => new Response(secret, {headers: {'Content-Type': 'application/json'}}),
      () => new Response('[]', {headers: {'Content-Type': 'text/html'}}),
      () => Response.json({access_token: 'bad\ntoken'}),
      () => Response.json(Array(101).fill(event)),
    ]) {
      const send = async (_, options) => options.method === stage ? failure() : token();
      const read = createFootprintIdentity({issuer, env, send, now: () => time});
      await assert.rejects(read(sub, time), unavailable);
    }
  }
});
