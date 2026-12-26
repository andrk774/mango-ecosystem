import csv
import datetime as dt
import io
from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import Field

import career
import identity
import personal
import settlement
import store as s
import support
from controls import Input, event, has, require, rows, session_list, shop, track

router = APIRouter()
router.include_router(support.router)
router.include_router(career.router)


def maintenance(c):
    now = s.now()
    personal.reminders(c)
    c.execute("DELETE FROM gateway_metrics WHERE hour<?", (now // 3600 - 23,))
    c.execute(
        "DELETE FROM tickets WHERE closed IS NOT NULL AND closed<=?",
        (now - 90 * 86400,),
    )
    c.execute(
        "DELETE FROM applications WHERE status='withdrawn' AND updated<=?",
        (now - 30 * 86400,),
    )
    c.execute("DELETE FROM notices WHERE at<?", (now - 30 * 86400,))
    c.execute("DELETE FROM meetings WHERE slot<?", (now - 3600,))
    c.execute(
        "DELETE FROM reminders WHERE bill IN (SELECT id FROM bills WHERE status!='pending')"
    )
    c.execute(
        """INSERT INTO notices SELECT NULL,owner,'meeting',cast(slot as text),? FROM meetings
      WHERE slot BETWEEN ? AND ? AND notified=0""",
        (now, now, now + 3600),
    )
    c.execute(
        "UPDATE meetings SET notified=1 WHERE slot BETWEEN ? AND ?", (now, now + 3600)
    )
    c.execute(
        """INSERT INTO notices SELECT NULL,b.name,'bill',r.bill,? FROM reminders r JOIN bills b ON r.bill=b.id
      WHERE r.at<=? AND r.notified=0 AND b.status='pending'""",
        (now, now),
    )
    c.execute("UPDATE reminders SET notified=1 WHERE at<=?", (now,))


def operations(c):
    return dict(
        metrics=rows(
            c,
            """SELECT gateway,mode,sum(calls) calls,sum(errors) errors,
            sum(total_ms)/sum(calls) average_ms,max(peak_ms) peak_ms
            FROM gateway_metrics WHERE hour>=? GROUP BY gateway,mode""",
            s.now() // 3600 - 23,
        ),
        incidents=rows(c, "SELECT * FROM incidents ORDER BY id DESC LIMIT 100"),
        ops=rows(c, "SELECT name FROM grants WHERE role='ops'"),
        vendors=rows(c, "SELECT * FROM vendors ORDER BY gateway"),
        stats=rows(
            c,
            """SELECT variant,event,count(*) count FROM stats GROUP BY variant,event
            UNION ALL SELECT variant,event||'.clicks',sum(hits) FROM measures GROUP BY variant,event
            UNION ALL SELECT a.variant,'guide_then_import',count(*) FROM stats a JOIN stats b USING(anonymous)
            WHERE a.event='guide' AND b.event='import' AND b.rowid>a.rowid GROUP BY a.variant""",
        ),
        logs=rows(c, "SELECT * FROM audit ORDER BY id DESC LIMIT 100"),
        alerts=rows(c, "SELECT * FROM alerts ORDER BY id DESC LIMIT 100"),
    )


@router.get("/api/desk")
def desk(req: Request, day: dt.date | None = None):
    day = day or dt.datetime.now(dt.timezone.utc).date()
    with s.db() as c:
        n = s.user(c, req)
        p, caps = shop(c, n, req=req)
        cfg = identity.settings()
        account = None
        if (
            cfg
            and c.execute(
                "SELECT 1 FROM links WHERE name=? AND issuer=?", (n, cfg[0])
            ).fetchone()
        ):
            account = cfg[0] + "/account/#/account-security/device-activity"
        seller = None
        if p:
            seller = settlement.report(c, p, day)
            seller["approval"] = rows(
                c, "SELECT gateway,at FROM approvals WHERE owner=?", p["name"]
            )
            seller["tested"] = [
                v[0]
                for v in c.execute(
                    "SELECT DISTINCT gateway FROM bills WHERE name=? AND status='paid' AND mode='test'",
                    (p["name"],),
                )
            ]
        return dict(
            **support.queue(c, n),
            **career.overview(c, n),
            day=day,
            shop=seller,
            sessions=session_list(c, n, req),
            identity_sessions=account,
            reminders=rows(
                c,
                "SELECT r.* FROM reminders r JOIN bills b ON b.id=r.bill WHERE b.name=?",
                n,
            ),
            meetings=rows(
                c,
                "SELECT slot,notified,channel FROM meetings LEFT JOIN meeting_preferences USING(owner) WHERE owner=?",
                n,
            ),
            consultation=rows(
                c,
                "SELECT m.owner,slot,channel FROM meetings m JOIN meeting_preferences USING(owner) WHERE slot>? ORDER BY slot",
                s.now(),
            )
            if has(c, n, "manager")
            else [],
            reserved=[
                v[0]
                for v in c.execute(
                    "SELECT slot FROM meetings WHERE slot>=?", (s.now(),)
                )
            ],
            leads=rows(c, "SELECT * FROM leads WHERE owner=?", n),
            prospects=(
                rows(
                    c,
                    "SELECT * FROM leads WHERE consent=1 AND stage!='done' AND (manager=? OR manager IS NULL) ORDER BY contact_at",
                    n,
                )
                if has(c, n, "manager")
                else []
            ),
            admin=operations(c) if has(c, n, "ops") else None,
        )


@router.get("/api/shop.csv")
def export(req: Request, day: dt.date):
    start = int(dt.datetime.combine(day, dt.time(), tzinfo=dt.timezone.utc).timestamp())
    with s.db(True) as c:
        n = s.user(c, req)
        p, _ = shop(c, n, "export", req=req)
        buf = io.StringIO()
        w = csv.writer(buf, delimiter=";")
        w.writerow(["order", "gateway", "mode", "store", "paid_utc", "kopecks"])
        for bid, gateway, mode, store, when, total in c.execute(
            """SELECT b.id,b.gateway,b.mode,b.store,b.paid,coalesce(b.net,'UNKNOWN') FROM sales b
          WHERE name=? AND paid>=? AND paid<? AND b.status IN ('paid','partial_refund') ORDER BY paid,b.id""",
            (p["name"], start, start + 86400),
        ):
            w.writerow(
                [
                    bid,
                    gateway,
                    mode,
                    "'" + store,
                    dt.datetime.fromtimestamp(when, dt.timezone.utc).isoformat(),
                    total,
                ]
            )
        event(c, n, "shop.export", day.isoformat())
    return Response(
        buf.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=shop.csv"},
    )


class Schedule(Input):
    channel: Literal["", "chat", "phone", "email", "text"] = ""
    at: int = Field(strict=True, ge=0, le=4102444800)
    bill: str = Field(default="", max_length=32)


@router.post("/api/schedule")
def schedule(req: Request, d: Schedule):
    with s.db(True) as c:
        n = s.user(c, req)
        if d.at and not s.now() < d.at < s.now() + 366 * 86400:
            s.error("Укажите будущее время в пределах года")
        if d.bill:
            b = c.execute(
                "SELECT status FROM bills WHERE name=? AND id=?", (n, d.bill)
            ).fetchone()
            if not b:
                s.error("Счёт не найден", 404)
            if d.at and b["status"] != "pending":
                s.error("Нет ожидающего счёта", 409)
            c.execute(
                "DELETE FROM notices WHERE owner=? AND ref=? AND kind='bill'",
                (n, d.bill),
            )
            c.execute("DELETE FROM reminders WHERE bill=?", (d.bill,))
            if d.at:
                c.execute("INSERT INTO reminders(bill,at) VALUES(?,?)", (d.bill, d.at))
        else:
            c.execute("DELETE FROM notices WHERE owner=? AND kind='meeting'", (n,))
            c.execute("DELETE FROM meetings WHERE owner=?", (n,))
            if d.at:
                if d.at % 1800:
                    s.error("Начало встречи в :00 или :30")
                if not c.execute(
                    "INSERT OR IGNORE INTO meetings(owner,slot) VALUES(?,?)", (n, d.at)
                ).rowcount:
                    s.error("Время уже занято", 409)
                if d.channel:
                    c.execute(
                        "INSERT INTO meeting_preferences VALUES(?,?)", (n, d.channel)
                    )
    return {"ok": True}


class Lead(Input):
    source: str = Field(min_length=2, max_length=40, pattern=r"^[\w .-]+$")
    channel: Literal["chat", "phone", "email"]
    at: int = Field(strict=True)
    consent: bool = Field(strict=True)


@router.post("/api/leads")
def lead(req: Request, d: Lead):
    if not d.consent or not s.now() < d.at < s.now() + 366 * 86400:
        s.error("Нужны согласие и будущее время")
    with s.db(True) as c:
        n = s.user(c, req)
        c.execute(
            """INSERT INTO leads(owner,source,stage,channel,contact_at,consent) VALUES(?,?,'new',?,?,1)
          ON CONFLICT(owner,source) DO UPDATE SET stage='new',channel=excluded.channel,contact_at=excluded.contact_at,consent=1 WHERE leads.consent=0""",
            (n, d.source.casefold(), d.channel, d.at),
        )
        return dict(
            c.execute(
                "SELECT * FROM leads WHERE owner=? AND source=?",
                (n, d.source.casefold()),
            ).fetchone()
        )


class Stage(Input):
    stage: Literal["contact", "test", "done", "withdraw"]


@router.post("/api/leads/{lid}")
def stage(req: Request, lid: int, d: Stage):
    with s.db(True) as c:
        n = s.user(c, req)
        if d.stage == "withdraw":
            result = c.execute(
                "UPDATE leads SET consent=0,stage='withdraw',channel=NULL,contact_at=NULL,manager=NULL WHERE id=? AND owner=?",
                (lid, n),
            )
        else:
            require(c, n, "manager")
            result = c.execute(
                """UPDATE leads SET stage=?,manager=? WHERE id=? AND consent=1 AND (manager IS NULL OR manager=?) AND stage=?""",
                (
                    d.stage,
                    n,
                    lid,
                    n,
                    {"contact": "new", "test": "contact", "done": "test"}[d.stage],
                ),
            )
        if not result.rowcount:
            s.error("Заявка недоступна", 409)
        event(c, n, "lead." + d.stage, lid)
    return {"ok": True}


class Incident(Input):
    area: Literal["payment", "import", "access", "restore"]
    scenario: Literal["timeout", "duplicate", "delay", "denied", "restore"]
    owner: str
    backup: str
    due: int = Field(strict=True)


@router.post("/api/incident")
def incident(req: Request, d: Incident):
    with s.db(True) as c:
        n = s.user(c, req)
        require(c, n, "ops")
        for person in [d.owner, d.backup]:
            require(c, person, "ops")
        if d.owner == d.backup or not s.now() < d.due < s.now() + 365 * 86400:
            s.error("Назначьте заместителя и срок")
        tid = c.execute(
            "INSERT INTO incidents(area,owner,backup,due,scenario) VALUES(?,?,?,?,?)",
            (d.area, d.owner, d.backup, d.due, d.scenario),
        ).lastrowid
        event(c, n, "incident.assign." + d.owner, tid)
        return {"id": tid}


class Update(Input):
    action: Literal["handover", "retested"]


@router.post("/api/incident/{tid}")
def update(req: Request, tid: int, d: Update):
    with s.db(True) as c:
        n = s.user(c, req)
        require(c, n, "ops")
        row = c.execute(
            "SELECT * FROM incidents WHERE id=? AND owner=? AND closed IS NULL",
            (tid, n),
        ).fetchone()
        if not row:
            s.error("Не назначено вам", 403)
        if d.action == "handover":
            require(c, row["backup"], "ops")
            c.execute(
                "UPDATE incidents SET owner=backup,backup=owner WHERE id=?", (tid,)
            )
        else:
            c.execute("UPDATE incidents SET closed=? WHERE id=?", (s.now(), tid))
        event(c, n, "incident." + d.action, tid)
    return {"ok": True}


@router.get("/api/trace/{bid}")
def trace(req: Request, bid: str):
    with s.db() as c:
        n = s.user(c, req)
        require(c, n, "ops")
        return rows(c, "SELECT * FROM audit WHERE ref=? ORDER BY id", bid)


@router.post("/api/experiment/{action}")
def experiment(
    req: Request,
    action: Literal["guide", "unknown_shown", "clarify", "understood", "retry_intent"],
):
    with s.db(True) as c:
        track(c, s.user(c, req), action)
    return {"ok": True}
