"""Read-only Cloud Doctor checks. Never infer PC delivery from VPS preparation."""
import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import re
import stat
import time

DAY_WINDOW = 30 * 3600
CHECK = 'Encrypted file SHA-256; decryption and restore are separate checks'
INVALID = (KeyError, TypeError, ValueError, OSError, OverflowError, RecursionError)


def read_regular(path, limit, digest=False, allow_empty=False):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as source:
        before = os.fstat(fd)
        if not stat.S_ISREG(before.st_mode) or before.st_size > limit or (not before.st_size and not allow_empty):
            raise ValueError('invalid metadata')
        if digest:
            result = hashlib.file_digest(source, 'sha256').hexdigest()
        else:
            result = source.read(limit + 1)
            if len(result) != before.st_size:
                raise ValueError('metadata changed')
        after = path.lstat()
        if (before.st_dev, before.st_ino, before.st_ctime_ns) != (after.st_dev, after.st_ino, after.st_ctime_ns):
            raise ValueError('changed during check')
        return result


def report(path, limit=16384):
    result = json.loads(read_regular(path, limit).decode('utf-8-sig'))
    if not isinstance(result, dict):
        raise ValueError('invalid report')
    return result


def timestamp(value, now):
    if type(value) not in (int, float) or not math.isfinite(value) or not 0 < value <= now:
        raise ValueError('invalid timestamp')
    return value


def utc(value):
    return dt.datetime.fromtimestamp(value, dt.timezone.utc).strftime('%d.%m.%Y %H:%M UTC')


def count(value):
    return type(value) is int and value > 0


def result(title, ok, detail):
    return dict(title=title, ok=bool(ok), detail=detail)


def delivery(root, now):
    title = 'Получение актуальной копии на ПК'
    try:
        backup = report(root/'backup-result.json')
        created = timestamp(backup['timestamp'], now)
        if backup.get('ok') is not True or now-created >= DAY_WINDOW:
            return result(title, False, 'Сначала проверьте свежесть и результат серверной копии')
    except INVALID:
        return result(title, False, 'Нет подтверждённого времени серверной копии')
    pending = 'Нет квитанции ПК за ' + utc(created)
    try:
        receipt = report(root/'pc-copy-result.json')
        generation = receipt['snapshot']
        at = timestamp(receipt['at'], now)
        source = timestamp(receipt['snapshot_timestamp'], now)
        if (receipt['ok'] is not True or at < source or not re.fullmatch('[a-f0-9]{64}', generation)
                or receipt['verification'] != CHECK or not count(receipt['files']) or not count(receipt['bytes'])):
            return result(title, False, pending)
        if source != created:
            return result(title, False, pending + '. Полученная квитанция относится к ' + utc(source))
        folder = root/'offsite'/generation
        if folder.is_symlink():
            return result(title, False, pending)
        manifest = report(folder/'manifest.json', 8 * 1024 * 1024)
        files = manifest['files']
        if (manifest['snapshot'] != generation or manifest['encryptedOnly'] is not True or
                manifest['snapshot_timestamp'] != created or not isinstance(files, list) or
                receipt['files'] != len(files) or not all(isinstance(f, dict) and count(f['bytes']) for f in files)
                or receipt['bytes'] != sum(f['bytes'] for f in files)
                or len(set(f['path'] for f in files)) != len(files)):
            return result(title, False, 'Квитанция не совпала с составом серверной копии')
        current = report(root/'backup-result.json')
        if current.get('ok') is not True or current.get('timestamp') != created:
            return result(title, False, 'Поколение сменилось во время проверки')
        return result(title, True, 'Снимок от ' + utc(created) + ' получен на ПК ' + utc(at) +
                      '. Восстановление проверяется отдельно')
    except INVALID:
        return result(title, False, pending)


def portable(suite, bundle, now):
    title = 'Переносная копия статистики PostgreSQL'
    try:
        data = report(suite/'quality/portable.json')
        created = timestamp(data['at'], now)
        cutoff = timestamp(data['cutoff'], now)
        if (data['verified'] is not True or data['clusters'] != 4 or not count(data['samples']) or
                not count(data['bytes']) or data['bytes'] != bundle.lstat().st_size or cutoff > created):
            return result(title, False, 'Проверьте полноту отчёта и размер архива')
        if read_regular(bundle, 128 * 1024 * 1024, digest=True) != data['sha256']:
            return result(title, False, 'Контрольная сумма переносного архива не совпадает')
        ok = now-created < DAY_WINDOW and now-cutoff < DAY_WINDOW
        return result(title, ok, ('Подготовлена на сервере ' if ok else 'Устарела. Последняя подготовка ') +
                      utc(created) + '. Наблюдений ' + str(data['samples']) + ', кластеры 4/4. SHA-256 совпадает')
    except INVALID:
        return result(title, False, 'Проверка переносной копии недоступна')


def completion(path, title, now):
    try:
        at = timestamp(int(read_regular(path, 32)), now)
        ok = now-at < DAY_WINDOW
        return result(title, ok, ('Последний успех ' if ok else 'Пропущено окно. Последний успех ') + utc(at))
    except INVALID:
        return result(title, False, 'Нет подтверждения успешного завершения')


AUDIT_LABELS = {
    'identity': 'Mango ID',
    'journal': 'Журнал имён',
    'socialnet': 'SocialNet',
    'messenger': 'Mango Messenger',
    'cloudbox': 'CloudBox',
}
AUDIT_DATABASES = tuple(AUDIT_LABELS)


def _audit_count(path, stamp):
    text = read_regular(path, 65536, allow_empty=True).decode('utf8')
    if not stamp - 1800 <= int(path.lstat().st_mtime) <= stamp:
        raise ValueError('different audit run')
    # A complete empty report is valid. Never count a partially parsed report.
    seen = set()
    missing = 0
    for line in text.splitlines():
        field, value = line.split('|')
        if field in seen or not re.fullmatch('[a-z0-9_]+', field) or not re.fullmatch('[0-9]{1,12}', value):
            raise ValueError('invalid lint summary')
        seen.add(field)
        if field == 'no_primary_key':
            missing = int(value)
    return missing


def audit(live, now, key_limit):
    title = 'Ночной аудит пяти баз PostgreSQL'
    try:
        stamp = timestamp(int(read_regular(live/'audit.ok', 32)), now)
    except INVALID:
        return result(title, False, 'Нет отметки завершения аудита. Не подтверждены ' +
                      ', '.join(AUDIT_LABELS.values()))
    counts = {}
    invalid = []
    for name in AUDIT_DATABASES:
        try:
            counts[name] = _audit_count(live/('lints-' + name + '.count'), stamp)
        except INVALID:
            invalid.append(AUDIT_LABELS[name])
    if invalid:
        return result(title, False, f'Проверено {len(counts)}/5 баз. Нет корректных отчётов этого запуска для ' +
                      ', '.join(invalid))
    try:
        missing = sum(counts.values())
        ok = now-stamp < DAY_WINDOW and missing <= key_limit
        detail = 'Проверено 5/5 баз ' + utc(stamp) + '. Без первичного ключа ' + str(missing)
        detail += ' (' + ', '.join(f'{AUDIT_LABELS[k]} — {v}' for k, v in counts.items()) + ')'
        if now-stamp >= DAY_WINDOW:
            detail += '. Отчёт устарел'
        if missing > key_limit:
            detail += '. Превышен порог ' + str(key_limit)
        return result(title, ok, detail)
    except INVALID:
        return result(title, False, 'Не подтверждены все пять отчётов одного запуска')


def cycle_checks(root, suite, bundle, now=None, key_limit=0):
    now = time.time() if now is None else now
    root, suite, bundle = Path(root), Path(suite), Path(bundle)
    return {
        'pc-backup': delivery(root, now),
        'pg-portable': portable(suite, bundle, now),
        'pg-wal-g-drill': completion(suite/'live/drill.ok', 'Изолированное восстановление WAL-G', now),
        'pg-night-audit': audit(suite/'live', now, key_limit),
    }
