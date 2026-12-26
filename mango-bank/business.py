"""Manual merchant records. No endpoints in this module can issue money."""

import calendar
import csv
import datetime as dt
import io
import re
import uuid

from fastapi import APIRouter, Request
from pydantic import Field

import store as s
from controls import Input, event, rows, shop
from personal import today

router = APIRouter()


class Expense(Input):
    key: uuid.UUID
    day: dt.date
    amount: int = Field(gt=0, le=1000000000, strict=True)
    title: str = Field(min_length=1, max_length=80)
    original: int = Field(default=0, ge=0)


@router.post("/api/expenses")
def expense(req: Request, d: Expense):
    with s.db(True) as c:
        actor = s.user(c, req)
        owner = shop(c, actor, "finance", req)[0]["name"]
        if d.day > today():
            s.error("Расход ещё не наступил")
        values = (
            str(d.day),
            d.title,
            (-d.amount if d.original else d.amount),
            d.original or None,
        )
        old = c.execute(
            "SELECT id,day,title,amount,original FROM expenses WHERE owner=? AND k=?",
            (owner, str(d.key)),
        ).fetchone()
        if old:
            if old[1:] != values:
                s.error("Этот запрос уже использован", 409)
            return {"id": old[0]}
        if d.original:
            row = c.execute(
                """SELECT day,amount+coalesce((SELECT sum(amount) FROM expenses WHERE original=e.id),0) remaining
                         FROM expenses e WHERE id=? AND owner=? AND original IS NULL""",
                (d.original, owner),
            ).fetchone()
            if not row or row["day"] > str(d.day) or row["remaining"] < d.amount:
                s.error("Проверьте исходный расход, дату и остаток возврата", 409)
        eid = c.execute(
            "INSERT INTO expenses(owner,actor,day,title,amount,original,k) VALUES(?,?,?,?,?,?,?)",
            (owner, actor, *values, str(d.key)),
        ).lastrowid
        event(c, actor, "expense.refund" if d.original else "expense.add", eid)
        return {"id": eid}


class Rate(Input):
    rate: int = Field(strict=True, ge=0, le=100)


@router.post("/api/reserve")
def reserve(req: Request, d: Rate):
    with s.db(True) as c:
        n = s.user(c, req)
        owner = shop(c, n, "finance", req)[0]["name"]
        c.execute("INSERT OR REPLACE INTO reserve_rate VALUES(?,?)", (owner, d.rate))
        event(c, n, "reserve.set", owner)
    return {"ok": True}


@router.get("/api/business")
def business(req: Request):
    with s.db() as c:
        p, caps = shop(c, s.user(c, req), "read", req)
        owner = p["name"]
        now = today()
        first = now.replace(day=1)
        previous = (first - dt.timedelta(days=1)).replace(day=1)
        days = min(now.day, calendar.monthrange(previous.year, previous.month)[1])
        periods = []
        rate = c.execute(
            "SELECT rate FROM reserve_rate WHERE owner=?", (owner,)
        ).fetchone()
        rate = rate[0] if rate else 0
        income = rows(
            c,
            """SELECT mode,gateway,count(*) count,sum(net) total,sum(net IS NULL) unknown FROM sales
           WHERE name=? AND status IN ('paid','partial_refund') AND paid IS NOT NULL AND date(paid,'unixepoch') BETWEEN ? AND ?
           GROUP BY mode,gateway ORDER BY mode,gateway""",
            owner,
            str(first),
            str(now),
        )
        for item in income:
            item["reserve"] = (
                (item["total"] * rate + 50) // 100
                if item["total"] is not None
                else None
            )
        if "finance" in caps:
            for start in (first, previous):
                end = start.replace(day=days)
                items = rows(
                    c,
                    "SELECT id,day,title,amount,original,actor FROM expenses WHERE owner=? AND day BETWEEN ? AND ? ORDER BY day DESC,id DESC",
                    owner,
                    str(start),
                    str(end),
                )
                periods.append(
                    dict(
                        start=start,
                        end=end,
                        items=items,
                        total=sum(i["amount"] for i in items),
                    )
                )
        return dict(
            periods=periods,
            rate=rate,
            income=income,
            start=first,
            cutoff=now,
            refundable=rows(
                c,
                """SELECT e.id,e.title,e.day,e.amount+coalesce(sum(r.amount),0) available FROM expenses e
            LEFT JOIN expenses r ON r.original=e.id WHERE e.owner=? AND e.original IS NULL GROUP BY e.id HAVING available>0 ORDER BY e.day DESC""",
                owner,
            )
            if "finance" in caps
            else [],
            reviews=rows(
                c, "SELECT * FROM opinions WHERE owner=? ORDER BY id DESC", owner
            )
            if "check" in caps
            else [],
        )


class Review(Input):
    party: str = Field(min_length=1, max_length=80)
    source: str = Field(max_length=150)
    day: dt.date | None = None
    reason: str = Field(min_length=3, max_length=200)


@router.post("/api/reviews")
def review(req: Request, d: Review):
    with s.db(True) as c:
        n = s.user(c, req)
        owner = shop(c, n, "check", req)[0]["name"]
        if bool(d.source) != bool(d.day) or d.day and d.day > today():
            s.error("Укажите источник вместе с фактической датой данных")
        rid = c.execute(
            "INSERT INTO opinions(owner,party,source,day,reason,actor,created) VALUES(?,?,?,?,?,?,?)",
            (
                owner,
                d.party,
                d.source,
                str(d.day) if d.day else None,
                d.reason,
                n,
                s.now(),
            ),
        ).lastrowid
        event(c, n, "review.add", rid)
        return {"id": rid}


class Removal(Input):
    reason: str = Field(min_length=3, max_length=200)


@router.post("/api/reviews/{rid}/remove")
def remove(req: Request, rid: int, d: Removal):
    with s.db(True) as c:
        n = s.user(c, req)
        owner = shop(c, n, "check", req)[0]["name"]
        if not c.execute(
            "UPDATE opinions SET removed_at=?,removed_by=?,removal=? WHERE id=? AND owner=? AND removed_at IS NULL",
            (s.now(), n, d.reason, rid, owner),
        ).rowcount:
            s.error("Нет активной отметки", 404)
        event(c, n, "review.remove", rid)
    return {"ok": True}


class Payroll(Input):
    text: str = Field(max_length=30000)
    expected: int = Field(gt=0, le=50000000000, strict=True)


@router.post("/api/payroll")
def payroll(req: Request, d: Payroll):
    with s.db() as c:
        shop(c, s.user(c, req), "payroll", req)
    reader = csv.reader(
        io.StringIO(d.text.lstrip("\ufeff")), delimiter=";", strict=True
    )
    ids = set()
    errors = []
    total = 0
    try:
        if next(reader, None) != ["code", "kopecks"]:
            s.error("Заголовок должен быть code;kopecks")
        for line in reader:
            if reader.line_num > 501:
                s.error("До 500 строк")
            if (
                len(line) != 2
                or not re.fullmatch("TEST-[0-9]{3,6}", line[0])
                or not re.fullmatch("[1-9][0-9]{0,7}", line[1])
            ):
                errors.append(
                    f"Строка {reader.line_num}. Нужен код TEST-001 и целое число копеек до 99 999 999"
                )
            elif line[0] in ids:
                errors.append(f"Строка {reader.line_num}. Повтор кода")
            else:
                ids.add(line[0])
                total += int(line[1])
    except csv.Error:
        s.error("Проверьте кавычки в CSV")
    if total != d.expected:
        errors.append("Контрольная сумма не совпадает")
    return dict(count=len(ids), total=total, errors=errors, ok=not errors)
