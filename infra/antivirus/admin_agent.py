#!/usr/bin/env python3
"""Fixed-purpose Linux operator: filesystem queue, no HTTP or arbitrary commands."""
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import time
import uuid

LIMITS = {'max_file_mb': (1, 1024), 'scan_timeout_ms': (5000, 180000),
          'max_archive_files': (100, 10000), 'max_recursion': (5, 30)}
DIRECTIVES = {'max_file_mb': 'MaxFileSize', 'scan_timeout_ms': 'MaxScanTime',
              'max_archive_files': 'MaxFiles', 'max_recursion': 'MaxRecursion'}
PROTECTED = {'ScanArchive': 'yes', 'AlertEncrypted': 'yes', 'AlertExceedsMax': 'yes',
             'OLE2BlockMacros': 'yes', 'EnableShutdownCommand': 'no'}
CONTAINER = 'mango-antivirus'


def stamp():
    return dt.datetime.now(dt.timezone.utc).isoformat()


def valid_config(c):
    return (isinstance(c, dict) and set(c) == set(LIMITS) | {'mirror'}
            and c['mirror'] in ('official', 'microsoft')
            and all(type(c[k]) is int and lo <= c[k] <= hi for k, (lo, hi) in LIMITS.items()))


def validate(job, expected_id):
    if not isinstance(job, dict) or str(uuid.UUID(expected_id)) != expected_id or job.get('id') != expected_id:
        raise ValueError('invalid identity')
    if set(job) - {'id', 'action', 'reason', 'actor', 'requested_at', 'revision', 'config'}:
        raise ValueError('unknown fields')
    if job.get('action') not in ('update', 'reload', 'configure'):
        raise ValueError('invalid action')
    if not isinstance(job.get('actor'), str) or not 1 <= len(job['actor']) <= 200:
        raise ValueError('invalid actor')
    if not isinstance(job.get('reason'), str) or not 10 <= len(job['reason'].strip()) <= 1000:
        raise ValueError('invalid reason')
    when = dt.datetime.fromisoformat(job['requested_at'].replace('Z', '+00:00'))
    age = (dt.datetime.now(dt.timezone.utc) - when).total_seconds()
    if not 0 <= age <= 600:
        raise ValueError('expired request')
    if job['action'] == 'configure' and (not valid_config(job.get('config'))
            or type(job.get('revision')) is not int or job['revision'] < 0):
        raise ValueError('invalid configuration')


def safe_read(path, maximum=65536):
    fd = os.open(path, os.O_RDONLY | getattr(os, 'O_NOFOLLOW', 0) | getattr(os, 'O_NONBLOCK', 0))
    with os.fdopen(fd, 'rb') as file:
        st = os.fstat(file.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_size > maximum or st.st_nlink != 1:
            raise ValueError('invalid file')
        data = file.read(maximum + 1)
        if len(data) > maximum:
            raise ValueError('oversize')
        return data


def atomic(path, content, mode=0o640, gid=None):
    temporary = path.with_name('.' + path.name + '.' + uuid.uuid4().hex)
    fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    try:
        with os.fdopen(fd, 'wb') as file:
            file.write(content if isinstance(content, bytes) else content.encode())
            if gid is not None:
                os.fchown(file.fileno(), 0, gid)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temporary, path)
        if os.name == 'posix':
            directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
    finally:
        temporary.unlink(missing_ok=True)


def options(text):
    result = {}
    for line in text.splitlines():
        if line.strip() and not line.lstrip().startswith('#'):
            key, value = line.split(None, 1)
            if key in result:
                raise ValueError('duplicate configuration directive')
            result[key] = value.strip()
    return result


def configuration(clamd, freshclam):
    d, f = options(clamd), options(freshclam)
    if any(d.get(k) != v for k, v in PROTECTED.items()):
        raise ValueError('scanner policy changed')
    if f.get('PrivateMirror'):
        if f['PrivateMirror'] != 'https://packages.microsoft.com/clamav/':
            raise ValueError('unknown mirror')
        mirror = 'microsoft'
    elif f.get('DatabaseMirror') == 'database.clamav.net':
        mirror = 'official'
    else:
        raise ValueError('unknown mirror')
    size = d.get('MaxFileSize', '')
    if not re.fullmatch(r'[0-9]+M', size):
        raise ValueError('unsupported size unit')
    config = {k: int(d[v]) for k, v in DIRECTIVES.items() if k != 'max_file_mb'}
    config.update(max_file_mb=int(size[:-1]), mirror=mirror)
    if not valid_config(config):
        raise ValueError('unsupported configuration')
    return config


def render(clamd, c):
    if not valid_config(c):
        raise ValueError('invalid configuration')
    lines = [line for line in clamd.splitlines()
             if not line.strip() or line.lstrip().startswith('#') or line.split()[0] not in DIRECTIVES.values()]
    for k, name in DIRECTIVES.items():
        lines.append(name + ' ' + str(c[k]) + ('M' if k == 'max_file_mb' else ''))
    fresh = ('DatabaseOwner clamav\nDatabaseDirectory /var/lib/clamav\n'
             'UpdateLogFile /var/log/clamav/freshclam.log\nLogTime yes\n'
             'LogRotate yes\nLogFileMaxSize 2M\nNotifyClamd /etc/clamav/clamd.conf\n')
    fresh += ('DatabaseMirror database.clamav.net\nScriptedUpdates yes\n' if c['mirror'] == 'official'
              else 'PrivateMirror https://packages.microsoft.com/clamav/\nScriptedUpdates no\n')
    result = '\n'.join(lines) + '\n'
    configuration(result, fresh)  # Never remove fail-closed archive protections.
    return result, fresh


def docker(*args, timeout=30):
    result = subprocess.run(['/usr/bin/docker', *args], capture_output=True, timeout=timeout, check=False)
    if result.returncode:
        raise RuntimeError('operator command failed')
    return result.stdout.decode('utf-8', errors='replace')


CLIENTS = ('messenger-api', 'socialnet-api', 'socialnet-worker', 'cloudbox', 'portal', 'portal-admin')
MAX_DATABASE_AGE = 48 * 3600


def signature_health(loaded, headers, now):
    """Compare daemon VERSION with the UTC timestamp and generation in CVD/CLD."""
    m = re.fullmatch(r'ClamAV [^/]+/(\d{1,10})/[^/\r\n]+', loaded)
    if not m:
        return {'state': 'unknown'}
    entries = []
    for line in headers.splitlines():
        fields = line.rstrip(' \0').split(':')
        if (len(fields) == 9 and fields[0] == 'ClamAV-VDB' and
                re.fullmatch(r'\d{1,10}', fields[2]) and re.fullmatch(r'\d{10}', fields[8])):
            entries.append((int(fields[2]), int(fields[8])))
    if not entries:
        return {'state': 'unknown'}
    disk, published = max(entries)
    memory = int(m[1])
    age = int(now - published)
    state = ('unknown' if age < 0 else 'stale' if age >= MAX_DATABASE_AGE else
             'mismatch' if disk != memory else 'current')
    return {'state': state, 'loaded': memory, 'available': disk,
            'age_seconds': age if age >= 0 else None, 'matched': disk == memory}


def client_status(containers):
    result = {}
    for service in CLIENTS:
        name = '/mango-ecosystem-' + service + '-1'
        row = next((c for c in containers if c.get('Name') == name), None)
        if row is None:
            result[service] = 'unknown'
            continue
        env = dict(pair.split('=', 1) for pair in row['Config']['Env'] if '=' in pair)
        network = 'mango-antivirus-private' in row['NetworkSettings']['Networks']
        address = env.get('MANGO_ANTIVIRUS_ADDR', 'mango-antivirus:3310')
        host = env.get('MANGO_ANTIVIRUS_HOST', 'mango-antivirus')
        port = env.get('MANGO_ANTIVIRUS_PORT', '3310')
        required = (env.get('MANGO_ANTIVIRUS_MODE') == 'required' and
                    address == 'mango-antivirus:3310' and host == 'mango-antivirus' and port == '3310')
        result[service] = ('offline' if not row['State']['Running'] else
                           'network' if not network else 'required' if required else 'check')
    return result


def monitor(run, version):
    # Diagnostics must not break administration of an otherwise available scanner.
    signatures = {'state': 'unknown'}
    clients = {}
    try:
        data = run('exec', CONTAINER, 'sh', '-ec',
                   'for f in /var/lib/clamav/daily.cld /var/lib/clamav/daily.cvd; do '
                   'if test -f "$f"; then head -c 512 "$f"; echo; fi; done', timeout=5)
        signatures = signature_health(version, data, time.time())
    except (OSError, RuntimeError, subprocess.TimeoutExpired, ValueError):
        pass
    try:
        rows = json.loads(run('inspect', *('mango-ecosystem-' + s + '-1' for s in CLIENTS), timeout=5))
        clients = client_status(rows)
    except (OSError, RuntimeError, subprocess.TimeoutExpired, TypeError, ValueError, KeyError, AttributeError):
        pass
    return {'signatures': signatures, 'clients': clients}


class Agent:
    def __init__(self, spool, release, gid=1000, runner=docker):
        self.spool, self.release, self.gid, self.run = Path(spool), Path(release), gid, runner
        self.private = self.spool / '.private'
        self.state_path = self.private / 'state.json'
        self.journal = self.private / 'pending.json'

    def load(self):
        clamd = safe_read(self.release / 'clamd.conf').decode()
        fresh = safe_read(self.release / 'freshclam.conf').decode()
        config = configuration(clamd, fresh)
        state = json.loads(safe_read(self.state_path, 131072)) if self.state_path.exists() else {'revision': 0, 'history': []}
        digest = hashlib.sha256((clamd + '\0' + fresh).encode()).hexdigest()
        if state.get('digest') and state['digest'] != digest:
            state['revision'] += 1
        state['digest'] = digest
        self.save(state)
        return clamd, fresh, config, state

    def save(self, state):
        atomic(self.state_path, json.dumps(state), 0o600)

    def assert_container(self):
        c = json.loads(self.run('inspect', CONTAINER))[0]
        mounts = {m['Destination']: m for m in c['Mounts']}
        for name in ('clamd.conf', 'freshclam.conf'):
            m = mounts.get('/etc/clamav/' + name, {})
            if m.get('Source') != str(self.release / name) or m.get('RW') is not False:
                raise RuntimeError('configuration mount mismatch')
        labels = c['Config']['Labels']
        if labels.get('com.docker.compose.project.config_files') != str(self.release / 'compose.yml'):
            raise RuntimeError('compose mismatch')
        return labels['com.docker.compose.project']

    def restart(self):
        project = self.assert_container()
        self.run('compose', '-p', project, '-f', str(self.release / 'compose.yml'), 'up', '-d',
                 '--no-deps', '--no-build', '--pull', 'never', '--force-recreate', 'antivirus', timeout=120)
        for _ in range(36):
            try:
                self.run('exec', CONTAINER, 'clamdscan', '--ping', '1', timeout=8)
                return
            except (RuntimeError, subprocess.TimeoutExpired):
                time.sleep(5)
        raise RuntimeError('scanner did not recover')

    def recover(self):
        if not self.journal.exists():
            return
        pending = json.loads(safe_read(self.journal, 131072))
        atomic(self.release / 'clamd.conf', pending['clamd'], 0o644)
        atomic(self.release / 'freshclam.conf', pending['freshclam'], 0o644)
        self.restart()
        self.journal.unlink()

    def configure(self, c, state, clamd, fresh):
        new_clamd, new_fresh = render(clamd, c)
        atomic(self.journal, json.dumps({'clamd': clamd, 'freshclam': fresh}), 0o600)
        try:
            atomic(self.release / 'clamd.conf', new_clamd, 0o644)
            atomic(self.release / 'freshclam.conf', new_fresh, 0o644)
            self.restart()
        except BaseException:
            self.recover()
            raise
        self.journal.unlink()
        state['revision'] += 1
        state['digest'] = hashlib.sha256((new_clamd + '\0' + new_fresh).encode()).hexdigest()

    def audit(self, entry, state):
        entry = dict(entry, previous=state.get('audit_hash', ''))
        digest = hashlib.sha256(json.dumps(entry, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
        entry['hash'] = digest
        fd = os.open(self.private / 'audit.jsonl', os.O_WRONLY | os.O_APPEND | os.O_CREAT | getattr(os, 'O_NOFOLLOW', 0), 0o600)
        with os.fdopen(fd, 'a', encoding='utf-8') as file:
            file.write(json.dumps(entry, ensure_ascii=False) + '\n');file.flush();os.fsync(file.fileno())
        state['audit_hash'] = digest

    def process(self, path):
        identity = path.stem
        if not re.fullmatch(r'[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}', identity):
            return
        claimed = self.private / (identity + '.json')
        os.replace(path, claimed)
        result_path = self.spool / 'results' / (identity + '.json')
        if result_path.exists():
            claimed.unlink();return
        result = {'id': identity, 'at': stamp(), 'result': 'failed', 'message': 'Действие отклонено. Проверьте настройки и повторите запрос.'}
        job = {}
        try:
            job = json.loads(safe_read(claimed, 8192));validate(job, identity)
            clamd, fresh, config, state = self.load()
            self.assert_container()
            if time.time() - state.get('last_action', 0) < 60:
                raise ValueError('cooldown')
            if job['action'] == 'configure' and job['revision'] != state['revision']:
                result['message'] = 'Настройки уже изменились. Обновите страницу перед сохранением.'
                raise ValueError('revision conflict')
            self.audit({'id': identity, 'at': stamp(), 'action': job['action'], 'actor': job['actor'],
                        'reason': job['reason'], 'result': 'started', 'before': config}, state)
            state['last_action'] = time.time();self.save(state)
            if job['action'] == 'configure':
                self.configure(job['config'], state, clamd, fresh)
                result['message'] = 'Настройки сохранены. ClamAV перезапущен и отвечает на проверку.'
            elif job['action'] == 'update':
                self.run('exec', CONTAINER, 'killall', '-USR1', 'freshclam')
                result['message'] = 'FreshClam получил запрос проверки обновлений. Загрузка новой базы ещё не подтверждена.'
            else:
                self.run('exec', CONTAINER, 'clamdscan', '--reload')
                result['message'] = 'Команда перечитывания баз принята ClamAV.'
            result['result'] = 'accepted' if job['action'] != 'configure' else 'success'
            self.save(state)
        except Exception:
            pass  # Raw command errors and filesystem locations never enter the UI.
        finally:
            atomic(result_path, json.dumps(result, ensure_ascii=False), gid=self.gid)
            if not isinstance(job, dict):
                job = {}
            state = json.loads(safe_read(self.state_path, 131072)) if self.state_path.exists() else {'revision': 0, 'history': []}
            entry = dict(result, action=str(job.get('action', 'invalid'))[:30], actor=str(job.get('actor', ''))[:200], reason=str(job.get('reason', ''))[:1000])
            self.audit(entry, state)
            entry['reason'] = entry['reason'][:250];entry['actor'] = entry['actor'][:128]
            state['history'] = (state.get('history', []) + [entry])[-20:];self.save(state)
            claimed.unlink(missing_ok=True)

    def once(self):
        status = {'at': stamp(), 'configured': False, 'healthy': False}
        try:
            self.recover()
            # Never replay a request interrupted by agent/host restart.
            for path in self.private.glob('*.json'):
                if re.fullmatch(r'[a-f0-9-]{36}', path.stem):
                    atomic(self.spool / 'results' / path.name, json.dumps({'id': path.stem, 'result': 'interrupted', 'message': 'Выполнение прервано. Проверьте состояние перед повтором.'}), gid=self.gid)
                    path.unlink()
            for path in sorted((self.spool / 'requests').glob('*.json'))[:1]:
                self.process(path)
            _, _, config, state = self.load();self.assert_container()
            status.update(configured=True, config=dict(config, revision=state['revision']), history=state['history'])
            self.run('exec', CONTAINER, 'clamdscan', '--ping', '1', timeout=8)
            status.update(healthy=True, version=self.run('exec', CONTAINER, 'clamdscan', '--version').strip()[:200])
            status.update(monitor(self.run, status['version']))
        finally:
            status['at'] = stamp()
            atomic(self.spool / 'status.json', json.dumps(status, ensure_ascii=False), gid=self.gid)


def main():
    import fcntl
    parser = argparse.ArgumentParser()
    parser.add_argument('--release', required=True)
    parser.add_argument('--spool', default='/var/lib/mango-antivirus-admin')
    parser.add_argument('--portal-gid', type=int, default=1000)
    args = parser.parse_args()
    if os.geteuid() != 0:
        raise SystemExit('root operator required')
    for path in [Path(args.release), *(Path(args.release) / n for n in ('compose.yml', 'clamd.conf', 'freshclam.conf')), Path(args.spool), Path(args.spool) / '.private']:
        st = path.lstat()
        if path.is_symlink() or st.st_uid != 0 or st.st_mode & 0o022:
            raise SystemExit('unsafe operator configuration')
    with open(Path(args.spool) / '.private' / 'lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        Agent(args.spool, args.release, args.portal_gid).once()


if __name__ == '__main__':
    main()
