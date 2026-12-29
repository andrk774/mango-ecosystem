"""Local, bounded probes. No remote URLs, command arguments or labels from users."""
import datetime as dt
import json
import math
import re
import socket
import ssl
import subprocess
import time
import urllib.parse
from pathlib import Path
from backup_cycle import result, INVALID
from night_window import run

DOMAINS = ('mangoecosystem.ru','id.mangoecosystem.ru','social.mangoecosystem.ru',
           'messenger.mangoecosystem.ru','cloud.mangoecosystem.ru')
SERVICES = ('portal','portal-admin','keycloak','socialnet-api','messenger-api','cloudbox')
DAY = 86400
ERRORS = INVALID + (subprocess.SubprocessError, IndexError, AttributeError, StopIteration)


def certificate(host):
    context = ssl.create_default_context()
    with socket.create_connection(('127.0.0.1',443),timeout=1) as raw:
        with context.wrap_socket(raw,server_hostname=host) as conn:
            return ssl.cert_time_to_seconds(conn.getpeercert()['notAfter'])


def tls_rows(now, probe=certificate):
    rows = {}
    for host in DOMAINS:
        title = 'TLS · '+host
        try:
            exp = probe(host)
            date = dt.datetime.fromtimestamp(exp,dt.timezone.utc).strftime('%d.%m.%Y %H:%M UTC')
            row = result(title, exp-now > 21*DAY, 'Действует до '+date+'. Продление через Caddy')
        except ERRORS:
            row = result(title,False,'Проверьте сертификат, цепочку доверия и настройки Caddy')
        rows['tls-'+host.split('.')[0]] = row
    return rows


def offset(value):
    scale = {'ns':1e-9,'us':1e-6,'µs':1e-6,'ms':1e-3,'s':1,'min':60}
    match = re.search(r'^\s*Offset:\s*([+-]?[0-9]+(?:\.[0-9]+)?)\s*(ns|us|µs|ms|s|min)\s*$',
                      value,re.MULTILINE)
    if not match:
        raise ValueError()
    value = float(match[1])*scale[match[2]]
    if not math.isfinite(value):
        raise ValueError()
    return value


def clock():
    synced = run(['timedatectl','show','--property=NTPSynchronized','--value']).strip()
    if synced != 'yes':
        return False,'Нет подтверждения синхронизации NTP'
    delta = offset(run(['timedatectl','timesync-status']))
    return abs(delta) <= 1, 'Последняя поправка NTP {:+.3f} мс'.format(delta*1000)


def disk_days():
    # One local mount, sufficient history, at least one fresh datapoint.
    fs = 'node_filesystem_avail_bytes{mountpoint="/"}'
    query = (f'({fs} / -deriv({fs}[24h])) and (count_over_time({fs}[24h]) >= 96) '
             f'and ({fs} offset 23h) and (time()-timestamp({fs}) < 180)')
    url = 'http://127.0.0.1:9090/api/v1/query?query='+urllib.parse.quote(query, safe='')
    data = json.loads(run(['docker','exec','mango-ecosystem-prometheus-1',
                           'wget','-qO-','-T','2',url]))
    point, = data['data']['result']
    return float(point['value'][1])/DAY


def trend(fetch=disk_days):
    days = fetch()
    if math.isnan(days):
        raise ValueError()
    if days < 0 or math.isinf(days):
        return True,'По данным за сутки свободное место не сокращается'
    if days < 1:
        estimate = '{:.1f} ч'.format(days*24)
    elif days > 90:
        estimate = 'свыше 90 дней'
    else:
        estimate = '{:.1f} дн.'.format(days)
    return days > 3,'До заполнения примерно '+estimate+' по изменению за сутки'


def fd_fraction(pid, proc=Path('/proc')):
    folder = proc/str(pid)
    text = (folder/'limits').read_text()
    soft = int(next(line for line in text.splitlines() if line.startswith('Max open files')).split()[3])
    if soft < 1:
        raise ValueError()
    count = sum(1 for _ in (folder/'fd').iterdir())
    return count/soft, count, soft


def descriptors():
    names = ['mango-ecosystem-'+name+'-1' for name in SERVICES]
    pids = run(['docker','inspect','--format','{{.State.Pid}}',*names]).splitlines()
    readings = []
    for name,value in zip(SERVICES,pids,strict=True):
        pid = int(value)
        if pid <= 1:
            raise ValueError()
        children = (Path('/proc')/value/'task'/value/'children').read_text().split()
        if len(children) > 128:
            raise ValueError()
        readings.append((fd_fraction(pid),name))
        for child in children:
            try:
                readings.append((fd_fraction(int(child)),name))
            except (FileNotFoundError,ProcessLookupError):
                continue
    (frac,count,soft),name = max(readings)
    return frac < 0.85, f'Наибольшая доля у {name} · {count} из {soft} ({frac:.1%})'


def capacity(now=None):
    rows = tls_rows(time.time() if now is None else now)
    for key,title,probe in [('time-sync','Синхронизация времени VPS',clock),
                            ('disk-trend','Прогноз заполнения диска',trend),
                            ('open-files','Файловые дескрипторы',descriptors)]:
        try:
            rows[key] = result(title,*probe())
        except ERRORS:
            rows[key] = result(title,False,'Нет достаточных данных для оценки')
    return rows
