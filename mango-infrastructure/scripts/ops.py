#!/usr/bin/env python3
"""Local Mango monitoring and backups. No data goes to external services."""
import argparse, datetime as dt, hashlib, json, os, shutil, subprocess, tempfile, time
from pathlib import Path
BASE=Path(__file__).resolve().parents[1]
COMPOSE=['docker','compose','-f',str(BASE/'compose.local.yaml')]
DUMP_DIR=Path(os.environ.get('MANGO_BACKUP_DIR',BASE/'backups')).resolve()
STATUS=BASE/'.runtime/ops/status.json'
MIN_FREE=256*1024**2
def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds')

def execute(cmd,**kw):
    return subprocess.run(cmd,check=True,stderr=subprocess.PIPE,timeout=kw.pop('timeout',30),
                          stdout=kw.pop('stdout',subprocess.PIPE),**kw).stdout

def publish(path,data,mode=0o600):
    path.parent.mkdir(parents=True,exist_ok=True)
    fd,name=tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf8') as out:
            json.dump(data,out,ensure_ascii=False)
            out.flush();os.fsync(out.fileno())
        os.chmod(name,mode)
        os.replace(name,path)
    finally:Path(name).unlink(missing_ok=True)

def digest(p):
    with p.open('rb') as src:return hashlib.file_digest(src,'sha256').hexdigest()

def pg(tool,local=False):
    return ([] if local else COMPOSE+['exec','-T','-u','postgres','db'])+[tool]

def check_file(d,local=False):
    meta=json.loads((d/'manifest.json').read_bytes())
    dump=d/'mango_id.dump'
    if not dump.is_file() or dump.stat().st_size!=meta['bytes'] or digest(dump)!=meta['sha256']:
        raise ValueError('archive checksum')
    with dump.open('rb') as file:
        execute([*pg('pg_restore',local),'--exit-on-error','--no-owner','--file=/dev/null'],stdin=file,timeout=1800)
    return meta

def snapshot(root=DUMP_DIR,local=False,min_free=MIN_FREE):
    root.mkdir(parents=True,exist_ok=True,mode=0o700)
    if root.stat().st_mode & 0o077:raise PermissionError('private backup folder required')
    if shutil.disk_usage(root).free<min_free:raise OSError('Low disk space')
    with tempfile.TemporaryDirectory(prefix='.writing-',dir=root) as stage:
        d=Path(stage);dump=d/'mango_id.dump'
        with dump.open('xb') as file:
            execute([*pg('pg_dump',local),*(() if local else ('-U','mango_db_admin')),'-Fc','--no-password','mango_id'],stdout=file,timeout=3600)
            file.flush();os.fsync(file.fileno())
        dump.chmod(0o600)
        publish(d/'manifest.json',dict(created=now(),bytes=dump.stat().st_size,sha256=digest(dump)))
        check_file(d,local)
        target=root/dt.datetime.now(dt.timezone.utc).strftime('mango-id-%Y%m%dT%H%M%S%fZ')
        d.rename(target)
        return target

def latest(root):
    return max(p for p in root.glob('mango-id-*Z') if p.is_dir() and not p.is_symlink())

def services():
    lines=execute(COMPOSE+['ps','--all','--format','json']).decode().strip()
    items=json.loads(lines) if lines.startswith('[') else [json.loads(l) for l in lines.splitlines()]
    return {x['Service']:x for x in items}

def event_count():
    sql="SELECT count(*) FROM public.event_entity WHERE type='LOGIN_ERROR' AND event_time > (extract(epoch FROM now())*1000)::bigint - 900000"
    return int(execute(pg('psql')+['-XAt','-U','mango_db_admin','-d','mango_id','-c',sql]))

def assess(rows,root,free,errors,stamp):
    checks={}
    def add(key,title,ok,detail):
        checks[key]=dict(title=title,ok=ok,incident=not ok,detail=detail)
    for key,title in dict(db='PostgreSQL',**{'redis-critical':'Redis · запись AOF'},caddy='Caddy',keycloak='Mango ID',portal='Портал').items():
        row=rows.get(key,{})
        ready=row.get('State')=='running' and row.get('Health')=='healthy'
        add(key,title,ready,'Готов' if ready else 'Нет подтверждения готовности')
    add('disk','Свободное место',free>=MIN_FREE,f'{free//1048576} МиБ')
    add('auth','Ошибки входа Mango ID',errors is not None and 0<=errors<20,
        'Нет данных' if errors is None else f'{errors} за 15 минут')
    try:
        directory=latest(root);m=json.loads((directory/'manifest.json').read_bytes())
        age=(stamp-dt.datetime.fromisoformat(m['created']).timestamp())/3600
        valid=(directory/'mango_id.dump').stat().st_size==m['bytes']>0 and 0<=age<=26
        add('backup','Копия базы Mango ID',valid,f'Возраст {age:.1f} ч · размер '+('проверен' if valid else 'или срок требуют проверки'))
        result=json.loads((directory/'verified.json').read_bytes())
        passed=result['sha256']==m['sha256'] and 0<=(stamp-dt.datetime.fromisoformat(result['checkedAt']).timestamp())<=26*3600
        add('verified','Чтение копии и SHA-256',passed,'Подтверждено' if passed else 'Нужна проверка')
    except (ValueError,OSError,TypeError,KeyError,AttributeError):
        if 'backup' not in checks:add('backup','Копия базы Mango ID',False,'Нет полной копии')
        add('verified','Чтение копии и SHA-256',False,'Нет свежего подтверждения')
    return checks

def verify(d,local=False):
    stamp=d/'verified.json'
    stamp.unlink(missing_ok=True)
    m=check_file(d,local)
    publish(stamp,dict(sha256=m['sha256'],checkedAt=now()))

def textfile(folder,checks,stamp):
    # Prometheus node_exporter textfile collector. No user IDs or IP labels.
    folder.mkdir(parents=True,exist_ok=True)
    lines=['# HELP mango_check_ok Local readiness, freshness and policy checks.',
           '# TYPE mango_check_ok gauge']
    for key,entry in sorted(checks.items()):
        lines.append('mango_check_ok{check="'+key+'"} '+str(int(entry['ok'])))
    lines+=['# HELP mango_watch_timestamp_seconds Last collection time.',
            '# TYPE mango_watch_timestamp_seconds gauge',
            'mango_watch_timestamp_seconds '+str(int(stamp))]
    fd,name=tempfile.mkstemp(dir=folder)
    try:
        with os.fdopen(fd,'w',encoding='ascii') as stream:
            stream.write(chr(10).join(lines)+chr(10))
            stream.flush();os.fsync(stream.fileno())
        os.chmod(name,0o644)
        os.replace(name,folder/'mango.prom')
    finally:Path(name).unlink(missing_ok=True)

def monitor():
    try:rows=services()
    except (OSError,ValueError,KeyError,subprocess.SubprocessError):rows={}
    try:errors=event_count()
    except (OSError,ValueError,subprocess.SubprocessError):errors=None
    free=shutil.disk_usage(DUMP_DIR if DUMP_DIR.exists() else BASE).free
    checks=assess(rows,DUMP_DIR,free,errors,time.time())
    try:old=json.loads(STATUS.read_bytes())
    except (OSError,ValueError):old={}
    events=old.get('incidents',[])
    for k,v in checks.items():
        prev=old.get('checks',{}).get(k,{}).get('ok')
        if prev!=v['ok'] and (prev is not None or not v['ok']):
            events.insert(0,dict(at=now(),title=v['title'],event='Восстановлено' if v['ok'] else 'Нужна проверка'))
    STATUS.parent.mkdir(exist_ok=True,parents=True)
    STATUS.parent.chmod(0o755)
    publish(STATUS,dict(checkedAt=now(),checks=checks,incidents=events[:100]),0o644)
    textfile(Path(os.environ.get('MANGO_TEXTFILE_DIR',STATUS.parent)),checks,time.time())
    return all(c['ok'] for c in checks.values())

if __name__=='__main__':
    os.umask(0o077)
    p=argparse.ArgumentParser()
    p.add_argument('action',choices=['backup','verify','monitor'])
    action=p.parse_args().action
    try:
        if action=='monitor':raise SystemExit(0 if monitor() else 2)
        target=snapshot() if action=='backup' else latest(DUMP_DIR)
        verify(target)
        print('Проверка архива пройдена',target.name)
    except Exception as exc:raise SystemExit('Операция не завершена — '+type(exc).__name__)
