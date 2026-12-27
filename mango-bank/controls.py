"""Capability checks and additive schema for a 0.1 installation."""

import os
import uuid

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

import schema4
import schema5
import store as s
from schema3 import SCHEMA as EXTRA

router = APIRouter()

VERSION = 5
SCHEMA = """
CREATE TABLE IF NOT EXISTS grants(name TEXT REFERENCES profiles,role TEXT,scope TEXT,PRIMARY KEY(name,role,scope));
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,at INTEGER,actor TEXT,event TEXT,ref TEXT,environment TEXT);
CREATE INDEX IF NOT EXISTS trace ON audit(ref,id);
CREATE TABLE IF NOT EXISTS checks(bill TEXT PRIMARY KEY REFERENCES bills,due INTEGER,tries INTEGER DEFAULT 0,lease TEXT,until_at INTEGER DEFAULT 0,checked INTEGER,failures INTEGER DEFAULT 0,paid INTEGER);
CREATE INDEX IF NOT EXISTS due ON checks(due);
CREATE INDEX IF NOT EXISTS merchant_bills ON bills(name,created);
CREATE TABLE IF NOT EXISTS flags(id INTEGER PRIMARY KEY,bill TEXT REFERENCES bills,rule TEXT,version INTEGER,evidence TEXT,inputs TEXT,opened INTEGER,decision TEXT,reviewer TEXT,UNIQUE(bill,rule,version));
CREATE TABLE IF NOT EXISTS gateway_metrics(hour INTEGER,gateway TEXT,mode TEXT,calls INTEGER,errors INTEGER,total_ms INTEGER,peak_ms INTEGER,PRIMARY KEY(hour,gateway,mode));
CREATE INDEX IF NOT EXISTS repeats ON bills(name,gateway,mode,store,amount,created);
CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY,owner TEXT,gateway TEXT,mode TEXT,kind TEXT,opened INTEGER,closed INTEGER);
CREATE UNIQUE INDEX IF NOT EXISTS one_alert ON alerts(owner,gateway,mode,kind) WHERE closed IS NULL;
CREATE TABLE IF NOT EXISTS registers(name TEXT,hash TEXT,result TEXT,PRIMARY KEY(name,hash));
CREATE TABLE IF NOT EXISTS approvals(owner TEXT,gateway TEXT,shop TEXT,at INTEGER,PRIMARY KEY(owner,gateway));
CREATE TABLE IF NOT EXISTS incidents(id INTEGER PRIMARY KEY,area TEXT,owner TEXT,backup TEXT,due INTEGER,scenario TEXT,closed INTEGER);
CREATE TABLE IF NOT EXISTS vendors(gateway TEXT PRIMARY KEY,owner TEXT,review INTEGER);
CREATE TABLE IF NOT EXISTS preferences(name TEXT PRIMARY KEY REFERENCES profiles,optin INTEGER,variant TEXT);
CREATE TABLE IF NOT EXISTS cohorts(name TEXT PRIMARY KEY REFERENCES profiles,anonymous TEXT UNIQUE);
CREATE TABLE IF NOT EXISTS stats(anonymous TEXT,event TEXT,variant TEXT,PRIMARY KEY(anonymous,event));
CREATE TABLE IF NOT EXISTS measures(anonymous TEXT,event TEXT,variant TEXT,hits INTEGER,PRIMARY KEY(anonymous,event));
CREATE TABLE IF NOT EXISTS funnel(bill TEXT REFERENCES bills,event TEXT,PRIMARY KEY(bill,event));
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT,client TEXT REFERENCES profiles,topic TEXT,bill TEXT REFERENCES bills,assignee TEXT REFERENCES profiles,created INTEGER,due INTEGER,closed INTEGER,revision INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reserves(ticket INTEGER PRIMARY KEY REFERENCES tickets ON DELETE CASCADE,agent TEXT REFERENCES profiles);
CREATE UNIQUE INDEX IF NOT EXISTS open_ticket ON tickets(client,bill) WHERE closed IS NULL;
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,ticket INTEGER REFERENCES tickets ON DELETE CASCADE,actor TEXT,at INTEGER,channel TEXT,body TEXT);
CREATE INDEX IF NOT EXISTS timeline ON messages(ticket,id);
CREATE TABLE IF NOT EXISTS documents(ticket INTEGER REFERENCES tickets ON DELETE CASCADE,kind TEXT,revision INTEGER,body TEXT,PRIMARY KEY(ticket,kind,revision));
CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY,role TEXT,team TEXT,city TEXT,experience TEXT,format TEXT,intern INTEGER,hr TEXT REFERENCES profiles,active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS applications(job INTEGER REFERENCES jobs,applicant TEXT REFERENCES profiles,status TEXT,updated INTEGER,PRIMARY KEY(job,applicant));
CREATE TABLE IF NOT EXISTS leads(id INTEGER PRIMARY KEY,owner TEXT REFERENCES profiles,source TEXT,stage TEXT,channel TEXT,contact_at INTEGER,consent INTEGER,manager TEXT REFERENCES profiles,UNIQUE(owner,source));
CREATE TABLE IF NOT EXISTS meetings(owner TEXT PRIMARY KEY REFERENCES profiles,slot INTEGER UNIQUE,notified INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS reminders(bill TEXT PRIMARY KEY REFERENCES bills,at INTEGER,notified INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY,owner TEXT,kind TEXT,ref TEXT,at INTEGER);
CREATE TABLE IF NOT EXISTS lessons(name TEXT,lesson TEXT,PRIMARY KEY(name,lesson));
CREATE VIEW IF NOT EXISTS monthly AS SELECT name,substr(day,1,7) month,category,
 sum(max(amount,0)) income,-sum(min(amount,0)) spent,count(*) count FROM entries GROUP BY name,month,category;
"""


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def rows(c, sql, *args):
    return [dict(x) for x in c.execute(sql, args)]


def event(c, actor, action, ref="", mode="local"):
    c.execute(
        "INSERT INTO audit(at,actor,event,ref,environment) VALUES(?,?,?,?,?)",
        (s.now(), actor, action, str(ref), mode),
    )


def migrate(c):
    old = c.execute("PRAGMA user_version").fetchone()[0]
    if old > VERSION:
        raise ValueError("База новее приложения")
    c.executescript(
        "BEGIN IMMEDIATE;\n"
        + s.SCHEMA
        + SCHEMA
        + EXTRA
        + schema4.SCHEMA
        + schema5.SCHEMA
    )
    # One tracking row per legacy bill, never use creation as a payment timestamp.
    if old < 2:
        c.execute(
            """INSERT OR IGNORE INTO checks(bill,due)
          SELECT id, CASE WHEN gateway!='demo' AND remote IS NOT NULL AND status IN ('pending','unknown') THEN created END FROM bills"""
        )
    c.execute("PRAGMA user_version=5")
    c.commit()


RIGHTS = {"read", "issue", "check", "export", "payroll", "finance"}
TEAMS = {"payment", "identity", "import", "general"}
STAFF = {"ops", "hr", "manager", "lead", "agent"}


def has(c, name, role, scope=""):
    return bool(
        c.execute(
            "SELECT 1 FROM grants WHERE name=? AND role=? AND scope=?",
            (name, role, scope),
        ).fetchone()
    )


def require(c, n, role):
    if not has(c, n, role):
        s.error("Нет полномочий", 403)


def change(c, n, role, scope="", grant=True, actor=None):
    if not c.execute("SELECT 1 FROM profiles WHERE name=?", (n,)).fetchone():
        raise ValueError("Нет пользователя")
    if role == "merchant" and not scope:
        if (
            grant
            and c.execute(
                "SELECT 1 FROM grants WHERE name=? AND role IN ('read','issue','check','export','payroll','finance')",
                (n,),
            ).fetchone()
        ):
            raise ValueError("Сначала отзовите делегирование")
        c.execute("UPDATE profiles SET merchant=? WHERE name=?", (int(grant), n))
        if not grant:
            c.execute(
                "UPDATE checks SET due=NULL WHERE bill IN (SELECT id FROM bills WHERE name=?)",
                (n,),
            )
            c.execute(
                "DELETE FROM sessions WHERE name IN (SELECT name FROM grants WHERE scope=? AND role IN ('read','issue','check','export','payroll','finance'))",
                (n,),
            )
            c.execute(
                "DELETE FROM grants WHERE scope=? AND role IN ('read','issue','check','export','payroll','finance')",
                (n,),
            )
            c.execute("DELETE FROM approvals WHERE owner=?", (n,))
    else:
        if role in RIGHTS:
            if grant and (
                not c.execute(
                    """SELECT 1 FROM profiles a JOIN profiles b ON a.example=b.example
                  WHERE a.name=? AND a.merchant=0 AND b.name=? AND b.merchant=1""",
                    (n, scope),
                ).fetchone()
            ):
                raise ValueError("Нужен магазин того же контура")
        elif role == "agent":
            if scope not in TEAMS:
                raise ValueError("Неверная очередь")
        elif role not in STAFF or scope:
            raise ValueError("Неверная роль")
        if grant:
            c.execute("INSERT OR IGNORE INTO grants VALUES(?,?,?)", (n, role, scope))
        else:
            c.execute(
                "DELETE FROM grants WHERE name=? AND role=? AND scope=?",
                (n, role, scope),
            )
            if role == "agent":
                for ticket in rows(
                    c,
                    "SELECT id FROM tickets WHERE assignee=? AND topic=? AND closed IS NULL",
                    n,
                    scope,
                ):
                    tid = ticket["id"]
                    standby = c.execute(
                        "SELECT agent FROM reserves WHERE ticket=?", (tid,)
                    ).fetchone()
                    replacement = (
                        standby[0]
                        if standby and has(c, standby[0], "agent", scope)
                        else None
                    )
                    c.execute(
                        "UPDATE tickets SET assignee=?,revision=revision+1 WHERE id=?",
                        (replacement, tid),
                    )
                    c.execute(
                        "INSERT INTO messages(ticket,actor,at,channel,body) VALUES(?,?,?,?,?)",
                        (
                            tid,
                            "system",
                            s.now(),
                            "system",
                            "Смена исполнителя · " + (replacement or "Общая очередь"),
                        ),
                    )
                    c.execute("DELETE FROM reserves WHERE ticket=?", (tid,))
                c.execute(
                    "DELETE FROM reserves WHERE agent=? AND ticket IN (SELECT id FROM tickets WHERE topic=?)",
                    (n, scope),
                )
            if role == "manager":
                c.execute("UPDATE leads SET manager=NULL WHERE manager=?", (n,))
    c.execute("DELETE FROM sessions WHERE name=?", (n,))
    event(
        c,
        actor or os.getenv("BANK_ADMIN", "local-admin"),
        ("grant." if grant else "revoke.") + role,
        n + "/" + scope,
    )


def shops(c, name):
    account = c.execute("SELECT * FROM profiles WHERE name=?", (name,)).fetchone()
    if account["merchant"]:
        return {name: (dict(account), RIGHTS)}
    result = {}
    for r in c.execute(
        """SELECT p.*,g.role FROM grants g JOIN profiles p ON p.name=g.scope
              WHERE g.name=? AND p.merchant=1 AND p.example=? ORDER BY p.name""",
        (name, account["example"]),
    ):
        if r["role"] in RIGHTS:
            profile = dict(r)
            cap = profile.pop("role")
            result.setdefault(r["name"], (profile, set()))[1].add(cap)
    return {k: v for k, v in result.items() if "read" in v[1]}


def shop(c, name, cap=None, req=None):
    available = shops(c, name)
    selected = next(iter(available), None)
    if len(available) > 1:
        key = s.digest(req.cookies.get(s.COOKIE, "")) if req else ""
        row = c.execute(
            "SELECT owner FROM active_shop WHERE session=?", (key,)
        ).fetchone()
        selected = row[0] if row else None
    if req and req.url.path != "/api/state":
        scope = req.query_params.get("shop")
        if scope is not None and scope != selected:
            s.error("Выгрузка другого магазина недоступна", 409)
        expected = req.headers.get("x-mango-shop") or scope
        if (expected and expected != selected) or (
            len(available) > 1 and not expected and (cap or selected)
        ):
            s.error("Магазин изменился. Обновите страницу", 409)
    owner, caps = available.get(selected, (None, set()))
    if cap and cap not in caps:
        s.error("Нет полномочий магазина", 403)
    return owner, caps


class Selection(Input):
    owner: str


@router.post("/api/select")
def select_shop(req: Request, d: Selection):
    with s.db(True) as c:
        n = s.user(c, req)
        if d.owner not in shops(c, n):
            s.error("Нет полномочий магазина", 403)
        c.execute(
            "INSERT OR REPLACE INTO active_shop VALUES(?,?)",
            (s.digest(req.cookies[s.COOKIE]), d.owner),
        )
        event(c, n, "shop.selected", d.owner)
    return {"ok": True}


def roles(c, n):
    return [
        x[0] for x in c.execute("SELECT distinct role FROM grants WHERE name=?", (n,))
    ]


def session_list(c, n, req):
    current = s.digest(req.cookies.get(s.COOKIE, ""))
    return [
        {
            "id": s.digest(r["hash"])[:24],
            "expires": r["expires"],
            "current": current == r["hash"],
        }
        for r in c.execute(
            "SELECT * FROM sessions WHERE name=? AND expires>? ORDER BY expires DESC",
            (n, s.now()),
        )
    ]


class Revoke(Input):
    id: str = Field(pattern="^(all|[0-9a-f]{24})$")


@router.post("/api/security/revoke")
def revoke(req: Request, d: Revoke):
    with s.db(True) as c:
        n = s.user(c, req)
        if d.id == "all":
            c.execute("DELETE FROM sessions WHERE name=?", (n,))
        else:
            key = next(
                (
                    x[0]
                    for x in c.execute("SELECT hash FROM sessions WHERE name=?", (n,))
                    if s.digest(x[0])[:24] == d.id
                ),
                None,
            )
            if not key:
                s.error("Сеанс не найден", 404)
            c.execute("DELETE FROM sessions WHERE hash=? AND name=?", (key, n))
        event(c, n, "sessions.revoked")
    return {"ok": True}


def preference(c, n):
    x = c.execute("SELECT optin,variant FROM preferences WHERE name=?", (n,)).fetchone()
    return dict(x) if x else {"optin": 0, "variant": "A"}


def track(c, n, action):
    p = preference(c, n)
    if p["optin"]:
        anon = c.execute("SELECT anonymous FROM cohorts WHERE name=?", (n,)).fetchone()
        if not anon:
            return
        c.execute(
            "INSERT OR IGNORE INTO stats VALUES(?,?,?)", (anon[0], action, p["variant"])
        )
        if action in ("retry_intent", "understood", "unknown_shown"):
            c.execute(
                "INSERT INTO measures VALUES(?,?,?,1) ON CONFLICT(anonymous,event) DO UPDATE SET hits=min(1000,hits+1)",
                (anon[0], action, p["variant"]),
            )


class Consent(Input):
    allow: bool = Field(strict=True)


@router.post("/api/privacy")
def privacy(req: Request, d: Consent):
    with s.db(True) as c:
        n = s.user(c, req)
        variant = "AB"[int(s.digest(n)[0], 16) % 2] if d.allow else "A"
        c.execute(
            "INSERT OR REPLACE INTO preferences VALUES(?,?,?)", (n, d.allow, variant)
        )
        if d.allow:
            c.execute(
                "INSERT OR IGNORE INTO cohorts VALUES(?,?)", (n, uuid.uuid4().hex)
            )
        else:
            for table in ("stats", "measures"):
                c.execute(
                    "DELETE FROM "
                    + table
                    + " WHERE anonymous IN (SELECT anonymous FROM cohorts WHERE name=?)",
                    (n,),
                )
            c.execute("DELETE FROM cohorts WHERE name=?", (n,))
        event(c, n, "analytics.on" if d.allow else "analytics.off")
    return {"ok": True}


def require_fresh(c, req):
    session = s.digest(req.cookies.get(s.COOKIE, ""))
    if not c.execute(
        "SELECT 1 FROM confirmations WHERE session=? AND at BETWEEN ? AND ?",
        (session, s.now() - 300, s.now()),
    ).fetchone():
        s.error("Для изменения доступа войдите заново и повторите действие", 428)


class Grant(Input):
    name: str = Field(pattern=r"^[a-z][a-z0-9_.-]{1,39}$")
    role: str
    grant: bool = Field(strict=True)


@router.post("/api/shop/grants")
def grant_right(req: Request, d: Grant):
    with s.db(True) as c:
        n = s.user(c, req)
        if (
            shop(c, n, "read", req)[0]["name"] != n
            or d.name == n
            or d.role not in RIGHTS
        ):
            s.error("Права изменяет владелец магазина", 403)
        require_fresh(c, req)
        if not c.execute(
            "SELECT 1 FROM profiles a JOIN profiles b ON a.example=b.example WHERE a.name=? AND a.merchant=0 AND b.name=?",
            (d.name, n),
        ).fetchone():
            s.error("Выберите сотрудника этого контура")
        if d.grant and d.role != "read" and not has(c, d.name, "read", n):
            s.error("Сначала предоставьте право просмотра")
        if not d.grant and not has(c, d.name, d.role, n):
            s.error("Такого права нет", 409)
        change(c, d.name, d.role, n, d.grant, actor=n)
        if not d.grant and d.role == "read":
            c.execute(
                "DELETE FROM grants WHERE scope=? AND name=? AND role IN ('issue','check','export','finance','payroll')",
                (n, d.name),
            )
        return {"ok": True}
