"""Compare scheduled starts with the matching systemd invocation only."""
import datetime as dt
import json
import os
import subprocess
import time

from backup_cycle import report, result, utc, INVALID

WINDOWS = {
    'mango-pg-portable': ('Переносной архив', 22, 50, 45),
    'mango-backup': ('Резервирование', 23, 15, 120),
    'mango-pg-wal-g': ('Проверка WAL-G', 1, 45, 45),
    'mango-pg-maintenance': ('Аудит PostgreSQL', 2, 45, 45),
}
CLUSTERS = ('identity', 'socialnet', 'messenger', 'cloudbox')
UTC = dt.timezone.utc
GRACE = 300


def run(args):
    return subprocess.run(args, env={**os.environ, 'LC_ALL':'C', 'TZ':'UTC'},
                          capture_output=True, text=True, check=True, timeout=4).stdout


def history(now):
    raw = run(['systemctl', 'show', '--no-pager', '-p',
               'Id,LastTriggerUSec,NextElapseUSecRealtime,ActiveState',
               *[name+'.timer' for name in WINDOWS]])
    timers = {}
    for block in raw.strip().split('\n\n'):
        fields = dict(line.split('=',1) for line in block.splitlines() if '=' in line)
        name = fields['Id'].removesuffix('.timer')
        if name in WINDOWS:
            timers[name] = fields
    rows = run(['journalctl','--quiet','--no-pager','-o','json','--lines=192',
                '--since=@'+str(int(now)-90000), '--until=@'+str(int(now)),
                '--output-fields=UNIT,JOB_RESULT,INVOCATION_ID',
                '_PID=1','JOB_TYPE=start', *['UNIT='+name+'.service' for name in WINDOWS]])
    return timers, [json.loads(line) for line in rows.splitlines()]


def epoch(text):
    return dt.datetime.strptime(text, '%a %Y-%m-%d %H:%M:%S UTC').replace(tzinfo=UTC).timestamp()


def detail(name, timer, events, now):
    title, hour, minute, minutes = WINDOWS[name]
    today = dt.datetime.fromtimestamp(now, UTC)
    due = today.replace(hour=hour, minute=minute, second=0, microsecond=0).timestamp()
    if due > now:
        due -= 86400
    def status(ok, message):
        return result('Таймер · '+title, ok, utc(due)+' · '+message)
    if timer.get('ActiveState') != 'active':
        return status(False, 'Таймер отключён или не подтверждён')
    try:
        next_at = epoch(timer['NextElapseUSecRealtime'])
        if not now-GRACE <= next_at <= due+86400+GRACE:
            return status(False, 'Следующий запуск вне расписания')
    except INVALID:
        return status(False, 'Неизвестно время следующего запуска')
    try:
        trigger = epoch(timer['LastTriggerUSec'])
    except INVALID:
        trigger = 0
    waiting = now < due+GRACE
    if not due <= trigger <= min(now,due+GRACE):
        return status(waiting, 'Ожидаем таймер' if waiting else 'Нет срабатывания таймера в окне')
    rows = [(int(e['__REALTIME_TIMESTAMP']) / 1e6, e.get('INVOCATION_ID'), e.get('JOB_RESULT'))
            for e in events if e.get('UNIT') == name+'.service']
    starts = [(at,uid) for at,uid,outcome in rows
              if trigger <= at <= min(trigger+30,now) and uid and outcome is None]
    if len(starts) != 1:
        return status(waiting and not starts, 'Не подтверждён однозначный старт службы')
    start, invocation = starts[0]
    ends = [(at,outcome) for at,uid,outcome in rows
            if uid == invocation and start <= at <= now and outcome is not None]
    if len(ends) != 1:
        pending = not ends and now-start <= minutes*60
        return status(pending, 'Ждём завершения' if pending else 'Нет однозначного результата службы')
    end, outcome = ends[0]
    if outcome != 'done':
        return status(False, 'Ошибка службы после запуска по таймеру. Повтор учитывается отдельно')
    return status(True, 'Успешно за '+str(round(end-start))+' с. Следующий запуск '+utc(next_at))


def night_checks(now=None, fetch=history):
    now = time.time() if now is None else now
    try:
        timers, rows = fetch(now)
        return {'night-'+name:detail(name,timers.get(name,{}),rows,now) for name in WINDOWS}
    except INVALID + (subprocess.SubprocessError,AttributeError):
        return {'night-'+name:result('Таймер · '+spec[0], False, 'Нет данных о плановом запуске')
                for name,spec in WINDOWS.items()}


def add_times(checks, root, now=None):
    now = time.time() if now is None else now
    try:
        info = report(root/'pgbackrest-result.json')
        clusters = info.get('clusters')
        if not isinstance(clusters,dict) or not 0 <= now-info['timestamp'] < 1200:
            clusters = {}
    except INVALID:
        clusters = {}
    for name in CLUSTERS:
        m = checks.get('pgmetrics-'+name)
        b = checks.get('pgbackrest-'+name)
        if m is not None:
            try:
                at = m['stats']['stamp']
                if type(at) not in (int,float) or not 0 <= now-at < 240:
                    raise ValueError()
                m['detail'] = ('Сбор ' if m['ok'] else 'Ошибка опроса. Последние данные ') + utc(at)
            except INVALID:
                m.update(ok=False, detail='Нет свежей отметки сбора за 4 минуты')
        if b is not None:
            try:
                item = clusters[name]
                full, restored = item['full'],item['restored']
                if not all(type(x) in (int,float) and 0 < x <= now for x in (full,restored)):
                    raise ValueError()
                b['detail'] = ('' if b['ok'] else 'Требуется проверка. ') + 'Полная копия '+utc(full)+'. Проверка восстановления '+utc(restored)
            except INVALID:
                b.update(ok=False,detail='Нет свежего отчёта о копии и восстановлении')
