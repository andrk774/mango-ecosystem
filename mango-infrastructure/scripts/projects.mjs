// Local Mango stack. Keep generated secrets out of logs, argv and source control.
import { randomBytes } from 'node:crypto';
import { chmodSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isIPv4 } from 'node:net';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const action = process.argv[2];
if (!['prepare', 'check', 'build', 'up', 'down', 'status', 'ca', 'export-images', 'import-images'].includes(action)) {
  console.error('node scripts/projects.mjs prepare|check|build|up|down|status|ca|export-images FILE|import-images FILE');
  process.exit(2);
}
process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const lan = process.env.MANGO_PHONE_IP || '';
if (lan && (!isIPv4(lan) || !/^(10[.]|192[.]168[.]|172[.](1[6-9]|2[0-9]|3[01])[.])/.test(lan)))
  throw new Error('MANGO_PHONE_IP должен быть частным IPv4 этого ПК');
const mode = lan ? 'mango-home' : 'mango-local';
const stamp = 'secrets/installation-mode';
if (existsSync(stamp) && readFileSync(stamp,'utf8').trim() !== mode)
  throw new Error('Смена центра входа недоступна. Для нового профиля нужна отдельная установка.');
if (lan && !existsSync(stamp) && existsSync('secrets/bootstrap'))
  throw new Error('Установите домашний профиль в новой папке до создания первой учётной записи.');
const envFile = 'generated/projects.env';
const env = { ...process.env };
for (const key of Object.keys(env)) if (key.startsWith('LOCAL_')) delete env[key];
function prepareKey(name, encoding = 'hex') {
  const file = 'secrets/' + name;
  try {
    writeFileSync(file, randomBytes(32).toString(encoding), { flag: 'wx', mode: 0o600 });
  } catch (err) { if (err.code !== 'EEXIST') throw err; }
  const data = readFileSync(file, 'utf8').trim();
  if (Buffer.from(data, encoding).length !== 32 || Buffer.from(data, encoding).toString(encoding) !== data)
    throw new Error('Проверьте ключ ' + name);
  return data;
}
function atomic(file, data, mode) {
  const tmp = file + '.' + randomBytes(8).toString('hex');
  writeFileSync(tmp, data, { mode: 0o600, flag: 'wx' });
  chmodSync(tmp, mode);
  renameSync(tmp, file);
}
if (action === 'prepare') {
  await import('./prepare-local.mjs');
  for (const path of ['config/init-keycloak.sh','config/Caddyfile.local','../infra/antivirus/clamd.conf']) {
    atomic('generated/mounts/' + path.split('/').at(-1), readFileSync(path), path.endsWith('.sh') ? 0o555 : 0o444);
  }
  if (!existsSync(stamp)) writeFileSync(stamp,mode,{flag:'wx',mode:0o600});
  if (lan) {
    const home = readFileSync('config/Caddyfile.local','utf8').replaceAll('id.mango.localhost','id.mango.home.arpa');
    atomic('generated/mounts/Caddyfile.home',home + `
https://id.mango.home.arpa:8443 {
  import mango_headers
  tls internal
  @login path /realms/mango-ecosystem/protocol/openid-connect/* /realms/mango-ecosystem/login-actions/* /resources/*
  handle @login {
    reverse_proxy keycloak:8080 {
      header_up Host id.mango.home.arpa
      header_up X-Forwarded-Host id.mango.home.arpa
      header_up X-Forwarded-Port 443
    }
  }
  respond 404
}
`,0o444);
  }
  const pairs = [];
  for (const [name, client] of Object.entries({ CLOUD: 'cloudbox-web', SOCIAL: 'socialnet-web', CHAT: 'mango-messenger-web' })) {
    const value = readFileSync('secrets/' + client, 'utf8').trim();
    if (!/^[a-zA-Z0-9_-]{32,}$/.test(value)) throw new Error('Проверьте ' + client);
    pairs.push('LOCAL_' + name + '_CLIENT=' + value);
    for (const suffix of name === 'SOCIAL' ? ['DB', 'SECRET'] : ['DB', 'SECRET', 'FORMS']) {
      const key = name + '_' + suffix;
      pairs.push('LOCAL_' + key + '=' + prepareKey('project-' + key.toLowerCase()));
    }
  }
  for (const key of ['chat-smtp', 'chat-calls'])
    atomic('generated/mounts/' + key, prepareKey(key, 'base64'), 0o444);
  atomic(envFile, pairs.join('\n') + '\n', 0o600);
  process.exit(0);
}
function compose(args, capture = false) {
  const proc = spawnSync('docker', ['compose', '-p', mode, '--env-file', envFile,
    '-f', 'compose.local.yaml', '-f', 'compose.projects.yaml', ...(lan ? ['-f','compose.phone.yaml'] : []), ...args], {
    env, stdio: capture ? ['ignore','pipe','inherit'] : 'inherit', encoding: 'utf8'
  });
  if (proc.error) throw proc.error;
  if (proc.status !== 0) process.exit(proc.status || 1);
  return proc.stdout;
}
if (action === 'export-images' || action === 'import-images') {
  if (!process.argv[3]) throw new Error('Укажите имя локального архива образов');
  const file = resolve(process.argv[3]);
  const images = [...new Set(compose(['config','--images'],true).trim().split(/\s+/))];
  if (!images.length || !images.every(i => /^[a-zA-Z0-9][a-zA-Z0-9._:/@-]*$/.test(i))) throw new Error('Проверьте имена образов');
  const args = action === 'export-images' ? ['save','-o',file,...images] : ['load','-i',file];
  if (action === 'export-images') writeFileSync(file, '', {flag:'wx',mode:0o600});
  const proc = spawnSync('docker', ['image',...args],{stdio:'inherit',env});
  if (proc.error) throw proc.error;
  if (proc.status !== 0) process.exit(proc.status || 1);
  const verify = spawnSync('docker',['image','inspect','--format','{{.Id}}',...images],{env,stdio:['ignore','ignore','inherit']});
  if (verify.status !== 0) throw new Error('Не все локальные образы доступны');
}
if (action === 'check') {
  const {services, networks} = JSON.parse(compose(['config','--format','json'], true));
  const realm = JSON.parse(readFileSync('generated/mango-realm.json', 'utf8'));
  const require = (ok, msg) => { if (!ok) throw new Error(msg); };
  for (const [n, svc] of Object.entries(services)) {
    for (const port of svc.ports || [])
      require((['mailpit','caddy'].includes(n) && port.host_ip === '127.0.0.1') || (lan && n === 'caddy' && port.host_ip === lan && Number(port.target) === 8443 && String(port.published) === '443'), 'Открытый порт ' + n);
  }
  if (lan) {
    require(services.caddy.ports.some(p=>p.host_ip===lan && Number(p.target)===8443),'Порт телефона');
    require(services.keycloak.environment.KC_HOSTNAME==='https://id.mango.home.arpa','Адрес телефона');
    require(realm.clients.some(c=>c.enabled && c.publicClient && c.clientId==='mango-mobile-bridge' && c.redirectUris.length===1 && c.redirectUris[0]==='app.mango.bridge:/oauth2redirect' && c.attributes['pkce.code.challenge.method']==='S256'),'Bridge PKCE');
  }
  const ip = services.caddy.networks.products.ipv4_address;
  for (const [n, prefix, pin] of [['cloudbox-audit','CB_MANGO','CB_MANGO_PINNED_IPS'],
    ['socialnet-mango-audit-api','MANGO_ID','MANGO_ID_TRUSTED_IPS'],
    ['messenger-audit','MANGO_ID','OIDC_LOCAL_IP']]) {
    const svc = services[n], e = svc.environment;
    const entry = realm.clients.find(c => c.clientId === e[prefix + '_CLIENT_ID']);
    require(entry?.enabled && entry.secret && entry.secret === e[prefix + '_CLIENT_SECRET'], 'Клиент ID ' + n);
    require(e[pin] === ip && e[prefix + '_ISSUER'] === services.portal.environment.OIDC_ISSUER, 'Адрес ID ' + n);
    require((e.AUTH_MODE || e.CB_AUTH_MODE) === 'ecosystem' && e.MANGO_ANTIVIRUS_MODE === 'required', 'Режим ' + n);
    require(Object.keys(svc.networks).every(k => networks[k].internal), 'Внешняя сеть ' + n);
  }
  for (const [n, links] of [['portal',['sessions','front','scanner']],['mailpit',['letters','identity']],['caddy',['front','products']]])
    for (const link of links) require(Object.hasOwn(services[n].networks,link), n + ' / ' + link);
  console.log('OK. Локальных сервисов ' + Object.keys(services).length + '. Проверены клиенты ID, сети и порты.');
}
if (action === 'build') { compose(['pull','--ignore-buildable']); compose(['build']); }
if (action === 'up') compose(['up','-d','--no-build','--pull','never']);
if (action === 'down') compose(['down']);
if (action === 'status') compose(['ps','--all']);
if (action === 'ca') {
  const cert = compose(['exec','-T','caddy','cat','/data/caddy/pki/authorities/local/root.crt'], true);
  if (!/^-----BEGIN CERTIFICATE-----[\s\w+/=]+-----END CERTIFICATE-----\s*$/.test(cert)) throw Error('Сертификат недоступен');
  atomic('generated/local-root.crt',cert,0o644);
}
