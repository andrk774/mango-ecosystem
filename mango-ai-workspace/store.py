"""The trusted control plane keeps immutable copies. Runners never see this directory."""

from contextlib import contextmanager
from pathlib import Path
import os
import sqlite3
import hashlib
import hmac
import time
import secrets
import re
import zlib
import json

HOME = Path(os.getenv("WORKSPACE_HOME", Path(__file__).parent / "var")).absolute()
SECURE = os.getenv("WORKSPACE_HTTPS", "0") == "1"
COOKIE = "__Host-maw" if SECURE else "maw_local"
SCHEMA = """
CREATE TABLE IF NOT EXISTS users(name TEXT PRIMARY KEY,salt TEXT,secret TEXT);
CREATE TABLE IF NOT EXISTS links(name TEXT PRIMARY KEY REFERENCES users,issuer TEXT,subject TEXT,UNIQUE(issuer,subject));
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,name TEXT REFERENCES users,expires INTEGER);
CREATE TABLE IF NOT EXISTS oidc(state TEXT PRIMARY KEY,browser TEXT,nonce TEXT,verifier TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS attempts(addr TEXT PRIMARY KEY,hits INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,title TEXT,owner TEXT REFERENCES users,rev INTEGER,source TEXT,updated INTEGER,tools TEXT);
CREATE TABLE IF NOT EXISTS members(project TEXT REFERENCES projects ON DELETE CASCADE,name TEXT REFERENCES users,role TEXT CHECK(role IN ('edit','read')),PRIMARY KEY(project,name));
CREATE TABLE IF NOT EXISTS versions(project TEXT REFERENCES projects ON DELETE CASCADE,rev INTEGER,body BLOB,author TEXT,ts INTEGER,note TEXT,PRIMARY KEY(project,rev));
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY,project TEXT REFERENCES projects ON DELETE CASCADE,ts INTEGER,author TEXT,note TEXT);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,project TEXT REFERENCES projects ON DELETE CASCADE,rev INTEGER,author TEXT,kind TEXT,provider TEXT,path TEXT,prompt TEXT,status TEXT,answer TEXT DEFAULT '',created INTEGER,updated INTEGER,lease TEXT,model TEXT);
CREATE TABLE IF NOT EXISTS usage(id TEXT PRIMARY KEY,owner TEXT,project TEXT,ts INTEGER,provider TEXT,model TEXT,input INTEGER,output INTEGER,cost REAL);
CREATE INDEX IF NOT EXISTS limits ON usage(owner,ts);
CREATE INDEX IF NOT EXISTS work ON jobs(status,created);
CREATE INDEX IF NOT EXISTS timeline ON events(project,id);
CREATE TABLE IF NOT EXISTS worker(id INTEGER PRIMARY KEY,seen INTEGER,providers TEXT);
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
    c = sqlite3.connect(HOME / "workspace.db", timeout=8)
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
        c.executescript(SCHEMA)
        c.execute("PRAGMA journal_mode=WAL")


def password(raw, salt):
    return hashlib.scrypt(raw.encode(), salt=salt.encode(), n=2**14, r=8, p=1).hex()


def account(name, raw=None, reset=False, subject=None):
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
        error("Войдите в рабочую область", 401)
    return row[0]


def role(c, name, pid, level="read", rev=None):
    row = c.execute(
        """SELECT p.*,CASE WHEN p.owner=? THEN 'owner' ELSE m.role END role FROM projects p LEFT JOIN members m ON m.project=p.id AND m.name=? WHERE p.id=?""",
        (name, name, pid),
    ).fetchone()
    if not row or not row["role"]:
        error("Проект недоступен", 404)
    if (
        level == "owner"
        and row["role"] != "owner"
        or level == "edit"
        and row["role"] == "read"
    ):
        error("Недостаточно прав", 403)
    if rev is not None and rev != row["rev"]:
        error("Версия изменилась. Скопируйте правки и обновите проект.", 409)
    return row


def audit(c, pid, name, note):
    c.execute(
        "INSERT INTO events(project,ts,author,note) VALUES(?,?,?,?)",
        (pid, now(), name, note),
    )
    c.execute(
        "DELETE FROM events WHERE project=? AND id NOT IN (SELECT id FROM events WHERE project=? ORDER BY id DESC LIMIT 300)",
        (pid, pid),
    )


def read(c, pid, rev):
    row = c.execute(
        "SELECT body FROM versions WHERE project=? AND rev=?", (pid, rev)
    ).fetchone()
    if not row:
        error("Версия недоступна", 404)
    return json.loads(zlib.decompress(row[0]))


def save(c, pid, name, prev, data, note):
    import files

    files.validate(data)
    rev = prev + 1
    if not c.execute(
        "UPDATE projects SET rev=?,updated=? WHERE id=? AND rev=?",
        (rev, now(), pid, prev),
    ).rowcount:
        error("Повторите загрузку", 409)
    raw = zlib.compress(
        json.dumps(data, ensure_ascii=False, sort_keys=True).encode(), 3
    )
    c.execute(
        "INSERT INTO versions VALUES(?,?,?,?,?,?)", (pid, rev, raw, name, now(), note)
    )
    c.execute(
        "DELETE FROM versions WHERE project=? AND rev>1 AND rev<=?", (pid, rev - 30)
    )
    c.execute(
        "UPDATE jobs SET status='cancelled',lease=NULL WHERE project=? AND status IN ('queued','running')",
        (pid,),
    )
    audit(c, pid, name, note)
    return rev


def create(c, name, title, data, source):
    if not title.strip():
        error("Нужно название")
    if (
        c.execute("SELECT count(*) FROM projects WHERE owner=?", (name,)).fetchone()[0]
        >= 25
    ):
        error("Лимит в 25 проектов", 429)
    pid = secrets.token_hex(12)
    c.execute(
        "INSERT INTO projects VALUES(?,?,?,0,?,?,?)",
        (pid, title.strip(), name, source, now(), '["review","json"]'),
    )
    save(c, pid, name, 0, data, "Создана рабочая копия")
    return {"id": pid}
