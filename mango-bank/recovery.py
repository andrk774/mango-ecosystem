"""Snapshots are immutable, never restored over a running database."""

import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from contextlib import closing
from pathlib import Path

import controls
import store as s


def integrity(c):
    if (
        c.execute("PRAGMA integrity_check").fetchone()[0] != "ok"
        or c.execute("PRAGMA foreign_key_check").fetchone()
    ):
        raise ValueError("Повреждена структура или связи")
    if (
        c.execute(
            """SELECT tx FROM ledger WHERE counterparty IS NOT NULL GROUP BY tx
        HAVING count(*)!=2 OR sum(amount)!=0 OR count(distinct name)!=2"""
        ).fetchone()
        or c.execute(
            """SELECT 1 FROM sent s LEFT JOIN ledger a ON a.tx=s.tx AND a.name=s.name
           LEFT JOIN ledger b ON b.tx=s.tx AND b.name=a.counterparty
           WHERE a.id IS NULL OR a.amount>=0 OR b.id IS NULL OR b.counterparty IS NOT a.name OR a.amount!=-b.amount"""
        ).fetchone()
    ):
        raise ValueError("Нарушена парность переводов")
    if c.execute(
        """SELECT 1 FROM ledger l WHERE counterparty IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sent WHERE tx=l.tx)"""
    ).fetchone():
        raise ValueError("Проводка без перевода")
    if c.execute("PRAGMA user_version").fetchone()[0] >= 2:
        if c.execute(
            "SELECT 1 FROM bills b LEFT JOIN checks j ON b.id=j.bill WHERE j.bill IS NULL"
        ).fetchone():
            raise ValueError("Счёт без состояния проверки")
        if (
            c.execute("SELECT coalesce(sum(income-spent),0) FROM monthly").fetchone()[0]
            != c.execute("SELECT coalesce(sum(amount),0) FROM entries").fetchone()[0]
        ):
            raise ValueError("Неверная сумма в журнале")
    return {
        k: c.execute(f"SELECT count(*),coalesce(sum(amount),0) FROM {k}").fetchone()[:]
        for k in ("ledger", "entries", "budgets", "bills")
    }


def sanitize(c):
    if c.execute("PRAGMA user_version").fetchone()[0] >= 5:
        c.execute("DELETE FROM family_access WHERE accepted IS NULL")
    for t in ("sessions", "attempts", "oidc"):
        c.execute("DELETE FROM " + t)
    c.execute("DELETE FROM approvals")
    if c.execute("PRAGMA user_version").fetchone()[0] >= 3:
        c.execute("DELETE FROM receipts")
        c.execute("DELETE FROM inbox")
        c.execute(
            "UPDATE checks SET due=NULL WHERE bill IN (SELECT id FROM bills WHERE remote IS NULL)"
        )
        c.execute("UPDATE permissions SET state='revoked' WHERE state='pending'")
    if c.execute("PRAGMA user_version").fetchone()[0] >= 4:
        c.execute("DELETE FROM confirmations")
        c.execute("DELETE FROM heartbeat")
        c.execute("UPDATE holds SET state='revoked' WHERE state='waiting'")
    c.execute("UPDATE checks SET lease=NULL,until_at=0")
    c.commit()
    c.execute("VACUUM")
    integrity(c)


def snapshot(filename, folder=None):
    if not re.fullmatch("[A-Za-z0-9_-][A-Za-z0-9._-]{0,100}\\.sqlite", filename):
        raise ValueError("Укажите имя новой копии .sqlite")
    root = Path(folder or s.HOME)
    target = root / filename
    if shutil.disk_usage(root).free < 3 * (s.HOME / "bank.db").stat().st_size + 2**20:
        raise OSError("Недостаточно места для копии")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        draft = Path(tmp) / "snapshot"
        draft.touch(mode=0o600)
        with (
            closing(sqlite3.connect(s.HOME / "bank.db")) as original,
            closing(sqlite3.connect(draft)) as copy,
        ):
            original.backup(copy)
            copy.execute("PRAGMA journal_mode=DELETE")
            copy.execute("PRAGMA foreign_keys=ON")
            sanitize(copy)
        os.link(draft, target)
    return target


def balances(c):
    personal = tuple(
        c.execute("SELECT name,sum(amount) FROM ledger GROUP BY name ORDER BY name")
    )
    journal = tuple(
        c.execute("SELECT name,sum(amount) FROM entries GROUP BY name ORDER BY name")
    )
    wallets = ()
    if c.execute("PRAGMA user_version").fetchone()[0] >= 4:
        wallets = tuple(
            c.execute("SELECT owner,id,balance FROM balances ORDER BY owner,id")
        )
        if (
            any(row[2] < 0 for row in wallets)
            or c.execute("""SELECT 1 FROM moves m
          JOIN wallets a ON m.src=a.id JOIN wallets b ON m.dst=b.id
          WHERE m.owner!=a.owner OR m.owner!=b.owner""").fetchone()
        ):
            raise ValueError("Нарушен учёт кошельков")
    shared = ()
    if c.execute("PRAGMA user_version").fetchone()[0] >= 5:
        shared = tuple(
            c.execute(
                "SELECT family,count(*),sum(amount) FROM family_entries GROUP BY family ORDER BY family"
            )
        )
    return personal, journal, wallets, shared


def restore(filename, folder):
    start = time.monotonic()
    source = Path(filename).resolve(strict=True)
    target = Path(folder).absolute()
    if target.exists():
        raise FileExistsError("Выберите новый каталог")
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        draft = Path(tmp) / "bank.db"
        draft.touch(mode=0o600)
        with (
            closing(
                sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
            ) as original,
            closing(sqlite3.connect(draft)) as copy,
        ):
            original.backup(copy)
            copy.execute("PRAGMA journal_mode=DELETE")
            copy.execute("PRAGMA foreign_keys=ON")
            before = integrity(copy)
            accounts = balances(copy)
            controls.migrate(copy)
            sanitize(copy)
            if before != integrity(copy) or accounts != balances(copy):
                raise ValueError("Суммы после миграции изменились")
            if any(
                copy.execute(f"SELECT 1 FROM {t}").fetchone()
                for t in ("sessions", "oidc", "attempts", "approvals")
            ):
                raise ValueError("Не очищены сессии или допуски")
        target.mkdir(mode=0o700)
        (target / "OFFLINE").touch(mode=0o600)
        os.link(draft, target / "bank.db")
    return dict(
        restored=str(target),
        at=s.now(),
        seconds=round(time.monotonic() - start, 3),
        totals=before,
    )


def drill(copy):
    with tempfile.TemporaryDirectory(dir=s.HOME) as tmp:
        info = restore(copy, Path(tmp) / "drill")
        with closing(sqlite3.connect(Path(tmp) / "drill" / "bank.db")) as c:
            integrity(c)
            c.execute("SELECT * FROM profiles LIMIT 1").fetchone()
        subprocess.run(
            [
                sys.executable,
                "-c",
                """
import store as s
from starlette.requests import Request
from uuid import uuid4
if not (s.HOME/"OFFLINE").is_file():raise RuntimeError("Not isolated")
name="drill"+uuid4().hex
pw=s.token()
s.account(name,pw)
token=s.login(name,pw,"local-drill")
req=Request({"type":"http","headers":[(b"cookie",(s.COOKIE+"="+token).encode())]})
with s.db() as c:
    if s.user(c,req)!=name:raise RuntimeError("Session failed")
""",
            ],
            cwd=Path(__file__).resolve().parent,
            env=dict(
                BANK_HOME=info["restored"],
                PAYMENT_MODE="offline",
                PYTHONDONTWRITEBYTECODE="1",
                PATH=os.environ["PATH"],
                # Windows needs its system directory to load the socket provider.
                **({"SystemRoot": os.environ["SystemRoot"]} if os.name == "nt" else {}),
            ),
            check=True,
            timeout=30,
        )
        info.update(login=True, relations=True, balances=True)
        del info["restored"]
    with s.db(True) as c:
        controls.event(c, "maintenance", "restore.verified")
    return info


def status(folder):
    root = Path(folder)
    latest = max(
        (p.stat().st_mtime for p in root.glob("*.sqlite") if p.is_file()), default=None
    )
    with s.db() as c:
        last = c.execute(
            "SELECT max(at) FROM audit WHERE event='restore.verified'"
        ).fetchone()[0]
    return dict(
        free_bytes=shutil.disk_usage(root).free,
        backup_age_seconds=int(s.now() - latest) if latest else None,
        restore_age_seconds=s.now() - last if last else None,
    )


def latest(folder):
    files = [
        p for p in Path(folder).glob("*.sqlite") if p.is_file() and not p.is_symlink()
    ]
    if not files:
        raise ValueError("Нет копии для испытания")
    return drill(max(files, key=lambda p: p.stat().st_mtime_ns))
