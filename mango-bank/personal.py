"""Owner-only planning, documents and search. No payment credentials here."""

import calendar
import csv
import datetime as dt
import io
import json
import re
from typing import Literal

from fastapi import APIRouter, Request, Response
from pydantic import Field

import insights
import payments
import store as s
from controls import Input, event, rows, shop

router = APIRouter()


def today():
    return dt.datetime.fromtimestamp(s.now(), dt.UTC).date()


class Pins(Input):
    actions: list[
        Literal[
            "send",
            "find",
            "goals",
            "calendar",
            "files",
            "issue",
            "panic",
            "entry",
            "approvals",
            "family",
        ]
    ] = Field(max_length=3)


@router.post("/api/pins")
def pins(req: Request, d: Pins):
    with s.db(True) as c:
        n = s.user(c, req)
        if len(set(d.actions)) != len(d.actions):
            s.error("Выберите разные действия")
        c.execute(
            "INSERT OR REPLACE INTO shortcuts VALUES(?,?)", (n, json.dumps(d.actions))
        )
    return {"ok": True}


def summary(c, n):
    pins = c.execute("SELECT actions FROM shortcuts WHERE owner=?", (n,)).fetchone()
    return dict(
        pins=json.loads(pins[0]) if pins else ["find", "goals", "calendar"],
        family_invites=c.execute(
            "SELECT count(*) FROM family_access WHERE member=? AND accepted IS NULL AND expires>?",
            (n, s.now()),
        ).fetchone()[0],
        pending=c.execute(
            "SELECT count(*) FROM permissions WHERE helper=? AND state='pending' AND expires>?",
            (n, s.now()),
        ).fetchone()[0],
    )


class Search(Input):
    source: Literal["all", "ledger", "entries", "bills"] = "all"
    q: str = ""
    category: str = Field(default="", max_length=32)
    literal: bool = False
    start: dt.date | None = None
    end: dt.date | None = None
    download: bool = False
    page: int = 0


@router.post("/api/find")
def find(req: Request, d: Search):
    source, q, start, end, download, page = (
        d.source,
        d.q,
        d.start,
        d.end,
        d.download,
        d.page,
    )
    if len(q) > 100 or not 0 <= page <= 1000000 or (start and end and start > end):
        s.error("Проверьте период и запрос")
    with s.db(download) as c:
        n = s.user(c, req)
        p, caps = shop(c, n, req=req)
        category = d.category
        parsed = None
        if not d.literal and not (start or end or category) and source != "bills":
            parsed = insights.parse_search(c, n, q, today())
            if parsed:
                q, category, start, end = (
                    parsed[k] for k in ("q", "category", "start", "end")
                )
        if category and source == "bills":
            s.error("У счетов магазина нет личной категории")
        term = q.strip().casefold()
        cents = None
        if re.fullmatch(r"[0-9]{1,10}([,.][0-9]{1,2})?", term):
            rub, _, kop = term.replace(",", ".").partition(".")
            cents = int(rub) * 100 + int(kop.ljust(2, "0"))
        queries = []
        args = []
        for table, key in (("ledger", "tx"), ("entries", "cast(id as text)")):
            if source in (table, "all"):
                queries.append(
                    f"SELECT '{table}' source,{key} ref,day,title,amount,category detail FROM {table} WHERE name=?"
                )
                args.append(n)
        if source == "bills" or (source == "all" and p and not category):
            if not p or download and "export" not in caps:
                s.error("Нет полномочий магазина", 403)
            queries.append("""SELECT 'bills' source,b.id ref,date(b.created,'unixepoch') day,b.title,b.amount,
                       b.mode||' · '||b.status||coalesce(' · '||a.external,'') detail
                       FROM bills b LEFT JOIN partners a ON a.bill=b.id WHERE b.name=?""")
            args.append(p["name"])
        c.create_function("normalized", 1, insights.normalize)
        c.create_function("fold", 1, lambda text: str(text).casefold())
        sql = (
            "SELECT * FROM ("
            + " UNION ALL ".join(queries)
            + """) WHERE day BETWEEN ? AND ?
           AND (?='' OR normalized(detail)=?)
           AND (instr(fold(title||' '||detail||' '||ref),?) OR abs(amount)=?) ORDER BY day DESC,source,ref DESC"""
        )
        args.extend(
            [
                str(start or dt.date.min),
                str(end or dt.date.max),
                category,
                insights.normalize(category),
                term,
                cents,
            ]
        )
        if not download:
            found = rows(c, sql + " LIMIT 51 OFFSET ?", *args, page * 50)
            return dict(items=found[:50], more=len(found) > 50, parsed=parsed)
        out = io.StringIO()
        writer = csv.writer(out, delimiter=";")
        writer.writerow(["source", "id", "day", "title", "rub", "detail"])

        def safe(v):
            return "'" + v if v.lstrip().startswith(("=", "+", "-", "@")) else v

        for kind, ref, day, title, amount, detail in c.execute(sql, args):
            writer.writerow(
                [
                    kind,
                    safe(ref),
                    day,
                    safe(title),
                    ("-" if amount < 0 else "") + payments.value(abs(amount)),
                    safe(detail),
                ]
            )
        event(c, n, "find.export", source)
        return Response(
            out.getvalue().encode("utf-8-sig"),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=selection.csv"},
        )


@router.get("/api/files")
def files(req: Request):
    with s.db() as c:
        n = s.user(c, req)
        return dict(
            imports=rows(
                c,
                """SELECT b.name author,b.fingerprint batch,i.created,i.matches,i.skipped,i.imported,i.total,
                count(e.id) remaining,coalesce(sum(e.amount),0) balance FROM batches b LEFT JOIN imports i
                ON i.owner=b.name AND i.batch=b.fingerprint LEFT JOIN entries e ON e.name=b.name AND e.batch=b.fingerprint
                WHERE b.name=? GROUP BY b.fingerprint ORDER BY i.created DESC""",
                n,
            ),
            months=rows(
                c,
                "SELECT substr(day,1,7) month,count(*) count FROM entries WHERE name=? GROUP BY month ORDER BY month DESC",
                n,
            ),
            docs=rows(
                c,
                """SELECT d.ticket,d.revision,d.kind,t.topic,t.created,t.closed,t.bill FROM documents d JOIN tickets t
                   ON t.id=d.ticket WHERE t.client=? ORDER BY d.ticket DESC,d.kind,d.revision DESC""",
                n,
            ),
        )


class Goal(Input):
    title: str = Field(min_length=1, max_length=60)
    target: int = Field(strict=True, gt=0, le=1000000000)
    deadline: dt.date


@router.post("/api/goals")
def goal(req: Request, d: Goal):
    with s.db(True) as c:
        n = s.user(c, req)
        if d.deadline < today():
            s.error("Дата цели уже прошла")
        return {
            "id": c.execute(
                "INSERT INTO goals(owner,title,target,deadline) VALUES(?,?,?,?)",
                (n, d.title, d.target, str(d.deadline)),
            ).lastrowid
        }


class Move(Input):
    origin: int = Field(ge=0)
    dest: int = Field(ge=0)
    amount: int = Field(strict=True, gt=0, le=1000000000)


@router.post("/api/goals/move")
def move(req: Request, d: Move):
    with s.db(True) as c:
        n = s.user(c, req)
        if d.origin == d.dest:
            s.error("Укажите разные цели")
        for gid, amount in ((d.origin, -d.amount), (d.dest, d.amount)):
            if (
                gid
                and not c.execute(
                    "UPDATE goals SET saved=saved+? WHERE owner=? AND id=? AND saved+? BETWEEN 0 AND target",
                    (amount, n, gid, amount),
                ).rowcount
            ):
                s.error("Проверьте доступность цели и сумму", 409)
    return {"ok": True}


@router.get("/api/plans")
def plans(req: Request):
    with s.db() as c:
        n = s.user(c, req)
        goals = rows(c, "SELECT * FROM goals WHERE owner=? ORDER BY deadline,id", n)
        now = today()
        for g in goals:
            end = dt.date.fromisoformat(g["deadline"])
            months = max(1, (end.year - now.year) * 12 + end.month - now.month + 1)
            g["monthly"] = (g["target"] - g["saved"] + months - 1) // months
        return dict(
            goals=goals,
            calendar=rows(c, "SELECT * FROM plans WHERE owner=? ORDER BY day,id", n),
        )


class Plan(Input):
    kind: Literal["subscription", "obligation"]
    day: dt.date
    title: str = Field(min_length=1, max_length=60)
    amount: int = Field(strict=True, gt=0, le=1000000000)


@router.post("/api/plans")
def plan(req: Request, d: Plan):
    with s.db(True) as c:
        n = s.user(c, req)
        if not today() <= d.day <= dt.date(2100, 12, 31):
            s.error("Проверьте дату платежа")
        return {
            "id": c.execute(
                "INSERT INTO plans(owner,kind,title,amount,day,anchor) VALUES(?,?,?,?,?,?)",
                (n, d.kind, d.title, d.amount, str(d.day), d.day.day),
            ).lastrowid
        }


@router.post("/api/plans/{pid}/stop")
def stop(req: Request, pid: int):
    with s.db(True) as c:
        n = s.user(c, req)
        if not c.execute("DELETE FROM plans WHERE owner=? AND id=?", (n, pid)).rowcount:
            s.error("Запись не найдена", 404)
        c.execute(
            "DELETE FROM notices WHERE kind='plan' AND owner=? AND ref=?", (n, str(pid))
        )
    return {"ok": True}


def reminders(c):
    now = today()
    for row in rows(
        c, "SELECT * FROM plans WHERE kind='subscription' AND day<?", str(now)
    ):
        year, month = now.year, now.month
        if min(row["anchor"], calendar.monthrange(year, month)[1]) < now.day:
            year, month = year + month // 12, month % 12 + 1
        nxt = dt.date(
            year, month, min(row["anchor"], calendar.monthrange(year, month)[1])
        )
        c.execute("UPDATE plans SET day=?,notified=0 WHERE id=?", (str(nxt), row["id"]))
        c.execute("DELETE FROM notices WHERE kind='plan' AND ref=?", (str(row["id"]),))
    limit = str(now + dt.timedelta(days=3))
    c.execute(
        """INSERT INTO notices SELECT NULL,owner,'plan',cast(id as text),? FROM plans WHERE notified=0 AND day<=?""",
        (s.now(), limit),
    )
    c.execute("UPDATE plans SET notified=1 WHERE notified=0 AND day<=?", (limit,))
    c.execute(
        "UPDATE permissions SET state='expired' WHERE state='pending' AND expires<=?",
        (s.now(),),
    )
    c.execute("DELETE FROM receipts WHERE expires<=?", (s.now(),))


class Channel(Input):
    channel: Literal["", "chat", "phone", "email", "text"]


@router.post("/api/meeting/channel")
def channel(req: Request, d: Channel):
    with s.db(True) as c:
        n = s.user(c, req)
        if not c.execute(
            "SELECT 1 FROM meetings WHERE owner=? AND slot>?", (n, s.now())
        ).fetchone():
            s.error("Запишитесь на будущую встречу", 409)
        c.execute("DELETE FROM meeting_preferences WHERE owner=?", (n,))
        if d.channel:
            c.execute("INSERT INTO meeting_preferences VALUES(?,?)", (n, d.channel))
    return {"ok": True}


@router.post("/api/security/panic")
def panic(req: Request):
    with s.db(True) as c:
        n = s.user(c, req)
        c.execute("UPDATE profiles SET frozen=1 WHERE name=?", (n,))
        c.execute(
            "UPDATE holds SET state='revoked' WHERE owner=? AND state='waiting'", (n,)
        )
        c.execute(
            "UPDATE permissions SET state='revoked' WHERE owner=? AND state='pending'",
            (n,),
        )
        c.execute("DELETE FROM sessions WHERE name=?", (n,))
        event(c, n, "security.freeze_all")
    return {"ok": True}
