import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

HOME = Path(os.getenv("BANK_HOME", Path(__file__).parent / "var")).absolute()
SECURE = os.getenv("BANK_HTTPS", "0") == "1"
COOKIE = "__Host-mgb" if SECURE else "mgb_local"
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt TEXT,secret TEXT);
CREATE TABLE IF NOT EXISTS links(name TEXT PRIMARY KEY REFERENCES users,issuer TEXT,subject TEXT,UNIQUE(issuer,subject));
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,name TEXT REFERENCES users,expires INTEGER);
CREATE TABLE IF NOT EXISTS oidc(state TEXT PRIMARY KEY,browser TEXT,nonce TEXT,verifier TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS attempts(addr TEXT PRIMARY KEY,hits INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS profiles(
 name TEXT PRIMARY KEY REFERENCES users, label TEXT NOT NULL, merchant INTEGER NOT NULL DEFAULT 0, example INTEGER NOT NULL DEFAULT 0,
 suffix TEXT NOT NULL, frozen INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS ledger(
 id INTEGER PRIMARY KEY, tx TEXT NOT NULL, name TEXT NOT NULL REFERENCES profiles, counterparty TEXT, 
 amount INTEGER NOT NULL CHECK(amount!=0), title TEXT NOT NULL, category TEXT NOT NULL, day TEXT NOT NULL, UNIQUE(tx,name));
CREATE INDEX IF NOT EXISTS history ON ledger(name,day,id);
CREATE TABLE IF NOT EXISTS sent(
 name TEXT REFERENCES profiles, k TEXT, fingerprint TEXT NOT NULL, tx TEXT NOT NULL, PRIMARY KEY(name,k));
CREATE TABLE IF NOT EXISTS entries(
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL REFERENCES profiles, day TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(amount!=0), title TEXT NOT NULL, category TEXT NOT NULL, batch TEXT);
CREATE INDEX IF NOT EXISTS journal ON entries(name,day,id);
CREATE TABLE IF NOT EXISTS batches(name TEXT REFERENCES profiles, fingerprint TEXT, PRIMARY KEY(name,fingerprint));
CREATE TABLE IF NOT EXISTS budgets(name TEXT REFERENCES profiles, month TEXT, category TEXT, amount INTEGER NOT NULL CHECK(amount>0),PRIMARY KEY(name,month,category));
CREATE TABLE IF NOT EXISTS bills(
 id TEXT PRIMARY KEY, name TEXT REFERENCES profiles, k TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0),
 title TEXT, gateway TEXT, mode TEXT, store TEXT, status TEXT, created INTEGER, remote TEXT, url TEXT,
 UNIQUE(name,k), UNIQUE(gateway,store,remote));
"""


def now():
    return int(time.time())


def token():
    return secrets.token_urlsafe(32)


def digest(v):
    return hashlib.sha256(v.encode()).hexdigest()


def error(message, code=400):
    from fastapi import HTTPException

    raise HTTPException(code, message)


@contextmanager
def db(write=False):
    c = sqlite3.connect(HOME / "bank.db", timeout=8)
    try:
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA foreign_keys=ON")
        c.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield c
        c.commit()
    finally:
        c.close()


def setup():
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    with db() as c:
        import controls

        c.commit()
        c.execute("PRAGMA journal_mode=WAL")
        controls.migrate(c)


def password(raw, salt):
    return hashlib.scrypt(raw.encode(), salt=salt.encode(), n=2**14, r=8, p=1).hex()


def account(
    name,
    raw=None,
    reset=False,
    subject=None,
    *,
    label=None,
    merchant=False,
    example=False,
):
    if not re.fullmatch("[a-z][a-z0-9_.-]{1,39}", name):
        raise ValueError("Логин из 2–40 латинских букв, цифр, _ . -")
    if not raw and not subject or raw and not 12 <= len(raw) <= 128:
        raise ValueError("Пароль от 12 до 128 символов")
    salt = token()
    secret = password(raw, salt) if raw else None
    with db(True) as c:
        if reset:
            if not c.execute(
                "UPDATE users SET salt=?,secret=? WHERE name=?", (salt, secret, name)
            ).rowcount:
                raise ValueError("Нет пользователя")
            c.execute("DELETE FROM sessions WHERE name=?", (name,))
        else:
            c.execute("INSERT INTO users VALUES(?,?,?)", (name, salt, secret))
            c.execute(
                "INSERT INTO profiles(name,label,merchant,example,suffix) VALUES(?,?,?,?,?)",
                (
                    name,
                    (label or name).strip()[:48],
                    int(merchant),
                    int(example),
                    str(secrets.randbelow(10000)).zfill(4),
                ),
            )
            c.execute(
                "INSERT INTO ledger(tx,name,amount,title,category,day) VALUES(?,?,?,?,?,date('now'))",
                (token(), name, 10000000, "Стартовый демо-баланс", "Пополнение"),
            )
        if subject:
            issuer = os.getenv("MANGO_ISSUER", "")
            if not issuer.startswith("https://") or not subject.strip():
                raise ValueError("Настройте Mango ID")
            c.execute("INSERT INTO links VALUES(?,?,?)", (name, issuer, subject))


def login(name, raw, addr):
    key = digest(addr)
    with db(True) as c:
        c.execute("DELETE FROM attempts WHERE expires<=?", (now(),))
        c.execute(
            "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(addr) DO UPDATE SET hits=hits+1",
            (key, now() + 300),
        )
        hits = c.execute("SELECT hits FROM attempts WHERE addr=?", (key,)).fetchone()[0]
        row = c.execute("SELECT * FROM users WHERE name=?", (name,)).fetchone()
    if hits > 15:
        error("Слишком много попыток. Подождите пять минут.", 429)
    trial = password(raw, row["salt"] if row else "no-user")
    if not row or not row["secret"] or not hmac.compare_digest(trial, row["secret"]):
        error("Проверьте логин и пароль", 401)
    with db(True) as c:
        if not c.execute(
            "SELECT 1 FROM users WHERE name=? AND secret=?", (name, trial)
        ).fetchone():
            error("Повторите вход", 401)
        c.execute("DELETE FROM attempts WHERE addr=?", (key,))
        return session(c, name)


def session(c, name):
    t = token()
    c.execute("DELETE FROM sessions WHERE expires<=?", (now(),))
    c.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(t), name, now() + 43200))
    c.execute("INSERT INTO confirmations VALUES(?,?)", (digest(t), now()))
    return t


def cookie(resp, t):
    resp.set_cookie(
        COOKIE, t, max_age=43200, httponly=True, samesite="lax", secure=SECURE, path="/"
    )


def user(c, req):
    row = c.execute(
        "SELECT name FROM sessions WHERE hash=? AND expires>?",
        (digest(req.cookies.get(COOKIE, "")), now()),
    ).fetchone()
    if not row:
        error("Войдите в Mango Bank", 401)
    return row[0]
