"""Smoke test in a disposable folder, with private Unix sockets and generated test data."""
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import os, shutil, time, subprocess, json
import ops
from ops import execute

@contextmanager
def pg(root):
    folder=root/'pg';data=str(folder)
    execute(['initdb','--no-locale','-E','UTF8','-U','mango_db_admin','--auth-host=scram-sha-256','--auth-local=trust','--data-checksums','-D',data])
    execute(['pg_ctl','-D',data,'-o',f"-k {root} -c listen_addresses='' -c shared_buffers=12MB",'-l',str(root/'postgres.log'),'-w','start'])
    try:yield
    finally:execute(['pg_ctl','-D',data,'-m','fast','-w','stop'])

def postgres(root,infra):
    with patch.dict(os.environ,PGHOST=str(root),PGUSER='mango_db_admin',PGDATABASE='postgres',PGPORT='5432',POSTGRES_USER='mango_db_admin'),pg(root):
        sql=lambda statement,db='mango_id':execute(['psql','-XAt','-v','ON_ERROR_STOP=1','-d',db,'-c',statement]).strip()
        init=(infra/'config/init-keycloak.sh').read_text().replace('/run/secrets/keycloak_db',str(infra/'secrets/keycloak-db'))
        execute(['sh','-eu'],input=init.encode())
        assert sql("SELECT NOT(rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls) FROM pg_roles WHERE rolname='keycloak'")==b't'
        sql("SET ROLE keycloak; CREATE TABLE public.sample (n int); INSERT INTO public.sample VALUES(42)")
        d=ops.snapshot(root/'backups',local=True,min_free=0)
        ops.verify(d,local=True)
        execute(['createdb','restore_demo'])
        execute(['pg_restore','--exit-on-error','-d','restore_demo',str(d/'mango_id.dump')])
        assert sql('SELECT n FROM public.sample','restore_demo')==b'42'
        checks=ops.assess({},root/'backups',0,None,time.time())
        assert checks['verified']['ok'] and checks['backup']['ok'] and not checks['disk']['ok'] and not checks['db']['ok']
        assert not ops.assess({},root/'backups',0,0,time.time()+100000)['backup']['ok']
        with (d/'mango_id.dump').open('ab') as out:out.write(b'bad-copy')
        try:ops.verify(d,local=True)
        except ValueError:pass
        else:raise AssertionError('modified copy accepted')
        assert not (d/'verified.json').exists()
        print('PostgreSQL roles, backup, restore, freshness and integrity OK')

def redis(root,infra):
    sock=str(root/'cache.sock')
    def command(role,*args):
        key='portal-redis' if role=='portal' else 'redis-monitor'
        env={**os.environ,'REDISCLI_AUTH':(infra/'secrets'/key).read_text()}
        return execute(['redis-cli','-s',sock,'--user',role,'--raw'],env=env,input=('\n'.join(args)+'\n').encode()).decode().splitlines()
    with (root/'redis.log').open('w') as log:
        r=subprocess.Popen(['redis-server','--port','0','--unixsocket',sock,'--dir',str(root),
            '--aclfile',str(infra/'generated/mounts/users.acl'),'--protected-mode','yes','--appendonly','yes','--appendfsync','everysec','--maxmemory','128mb','--maxmemory-policy','noeviction'],stdout=log,stderr=log)
        try:
            for i in range(100):
                if Path(sock).exists():break
                time.sleep(.04)
            assert command('monitor','PING')==['PONG']
            assert 'aof_last_write_status:ok' in command('monitor','INFO persistence')
            assert command('portal','MULTI','SET mango:portal:sample one EX 60','GET mango:portal:sample','EXEC')==['OK','QUEUED','QUEUED','OK','one']
            print('Redis ACL, AOF, portal transaction OK')
        finally:
            r.terminate();r.wait(timeout=10)

if __name__=='__main__':
    with TemporaryDirectory(prefix='mango-check-') as tmp:
        root=Path(tmp)
        infra=root/'mango-infrastructure'
        for path in ['mango-id/scripts/realm.js','mango-infrastructure/scripts/prepare-local.mjs','mango-infrastructure/config/init-keycloak.sh']:
            (root/path).parent.mkdir(exist_ok=True,parents=True)
            shutil.copyfile(ops.BASE.parent/path,root/path)
        for _ in range(2):execute(['node',str(infra/'scripts/prepare-local.mjs')])
        assert (infra/'generated/mounts').stat().st_mode & 0o077==0
        folder=root/'test-metrics'
        with patch.object(ops,'STATUS',folder/'status.json'),patch.object(ops,'DUMP_DIR',root/'test-stats'),patch.object(ops,'services',return_value={}),patch.object(ops,'event_count',return_value=0),patch.dict(os.environ,MANGO_TEXTFILE_DIR=str(folder)):
            assert not ops.monitor()
            assert 'mango_check_ok{check="backup"} 0' in (folder/'mango.prom').read_text()
            assert len(json.loads((folder/'status.json').read_bytes())['incidents'])>0
            assert not ops.monitor()
            print('Monitoring JSON and Prometheus OK')
        redis(root,infra)
        postgres(root,infra)
