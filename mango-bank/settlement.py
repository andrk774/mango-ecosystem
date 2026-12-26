"""Read-only gateway polling. Neither a redirect nor a register changes payment state."""

import asyncio
import datetime as dt
import json
import logging
import os
import secrets
import time
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field

import payments as pay
import store as s
from controls import Input, event, rows, shop

router = APIRouter()
ALLOWED = {
    "unknown": {"pending", "paid", "cancelled", "partial_refund", "refunded"},
    "pending": {"paid", "cancelled", "partial_refund", "refunded"},
    "paid": {"partial_refund", "refunded"},
    "partial_refund": {"refunded"},
    "refunded": set(),
    "cancelled": set(),
}
ERRORS = (pay.Unverified, TypeError, ValueError, KeyError, OSError, AttributeError)
RETRIES = (30, 90, 300, 900, 1800, 3600, 10800, 21600, 43200)
RULES = {
    "mismatch": 1,
    "retry": 1,
    "amount": 1,
    "timeout": 1,
    "transition": 1,
    "store": 1,
    "identity": 1,
}


def evaluate(rule, version, inputs):
    if version != 1:
        return None
    if rule == "retry":
        return inputs["repetitions"] >= 3 and inputs["window"] <= 60
    if rule == "amount":
        return inputs["new"] >= max(100000, inputs["previous"] * 10)
    return bool(inputs["mismatch"])


def flag(c, bid, rule, signal, inputs=None):
    if rule in os.getenv("BANK_DISABLED_RULES", "").split(","):
        return
    if inputs is None:
        inputs = {"mismatch": signal}
    if not evaluate(rule, RULES[rule], inputs):
        return
    c.execute(
        "INSERT OR IGNORE INTO flags(bill,rule,version,evidence,inputs,opened) VALUES(?,?,?,?,?,?)",
        (bid, rule, RULES[rule], signal, json.dumps(inputs), s.now()),
    )


def log(c, b, stage, actor="worker"):
    event(c, actor, stage, b["id"], b["mode"])


def record(c, b, phase):
    if b["gateway"] != "demo":
        c.execute("INSERT OR IGNORE INTO funnel VALUES(?,?)", (b["id"], phase))


def register(c, b, actor):
    c.execute("INSERT INTO checks(bill) VALUES(?)", (b["id"],))
    log(c, b, "bill.created", actor)
    record(c, b, "created")
    if b["gateway"] == "demo":
        return
    hist = rows(
        c,
        "SELECT id,amount,created FROM bills WHERE name=? AND gateway=? AND mode=? AND store=? AND id!=? ORDER BY rowid DESC LIMIT 1",
        b["name"],
        b["gateway"],
        b["mode"],
        b["store"],
        b["id"],
    )
    if hist:
        flag(
            c,
            b["id"],
            "amount",
            "Рост ≥10× и сумма ≥1000 ₽",
            {"new": b["amount"], "previous": hist[0]["amount"]},
        )
    # Anchor a burst on its earliest equal amount, even after unrelated orders.
    series = rows(
        c,
        """SELECT id,created FROM bills
        WHERE name=? AND gateway=? AND mode=? AND store=? AND amount=?
        AND created BETWEEN ? AND ? AND id!=? ORDER BY created,rowid LIMIT 2""",
        b["name"],
        b["gateway"],
        b["mode"],
        b["store"],
        b["amount"],
        b["created"] - 60,
        b["created"],
        b["id"],
    )
    if len(series) == 2:
        flag(
            c,
            series[0]["id"],
            "retry",
            "≥3 одинаковых сумм за 60 секунд",
            {
                "repetitions": len(series) + 1,
                "window": b["created"] - series[0]["created"],
            },
        )


def mark(c, b, status, actor):
    bid = b["id"]
    c.execute(
        "UPDATE bills SET status=?,url=CASE WHEN ?='pending' THEN url ELSE NULL END WHERE id=?",
        (status, status, bid),
    )
    if status in pay.FINAL:
        c.execute("DELETE FROM reminders WHERE bill=?", (bid,))
        c.execute("DELETE FROM notices WHERE kind='bill' AND ref=?", (bid,))
    if status == "paid":
        c.execute(
            "UPDATE checks SET paid=coalesce(paid,?) WHERE bill=?", (s.now(), bid)
        )
        record(c, b, "paid")
    if status == "partial_refund":
        c.execute(
            "UPDATE checks SET paid=coalesce(paid,?) WHERE bill=?", (s.now(), bid)
        )
    c.execute(
        """INSERT INTO delivery(id,bill,status,created,due)
        SELECT ?,bill,?,?,? FROM partners WHERE bill=?""",
        (secrets.token_hex(16), status, s.now(), s.now(), bid),
    )
    log(c, b, "status." + status, actor)


def verify(bid, req=None, remote=""):
    """Claim in one transaction, call provider outside SQLite, compare and set."""
    lease = secrets.token_hex(16)
    with s.db(True) as c:
        actor = s.user(c, req) if req else "worker"
        if req:
            p, _ = shop(c, actor, "check", req=req)
        else:
            p = c.execute(
                "SELECT p.* FROM bills b JOIN profiles p ON p.name=b.name WHERE b.id=? AND p.merchant=1",
                (bid,),
            ).fetchone()
            if not p:
                return
        b = c.execute(
            "SELECT * FROM bills WHERE name=? AND id=?", (p["name"], bid)
        ).fetchone()
        if not b:
            s.error("Счёт не найден", 404)
        b = dict(b)
        job = c.execute("SELECT * FROM checks WHERE bill=?", (bid,)).fetchone()
        if not job:
            c.execute("INSERT INTO checks(bill) VALUES(?)", (bid,))
            job = c.execute("SELECT * FROM checks WHERE bill=?", (bid,)).fetchone()
        if not req and (not job["due"] or job["due"] > s.now()):
            return
        cfg = pay.enabled(c, p).get(b["gateway"])
        if not cfg or b["gateway"] == "demo" or cfg[:2] != (b["mode"], b["store"]):
            if req:
                s.error("Проверьте режим и настройки магазина", 409)
            c.execute(
                "UPDATE checks SET due=?,failures=failures+1 WHERE bill=?",
                (s.now() + 900, bid),
            )
            flag(c, bid, "store", "Профиль магазина не совпал")
            return
        if not b["remote"] and not req:
            # Never trust an ID in a notification until the merchant API has
            # matched the store, order, mode, currency and exact amount.
            candidate = c.execute(
                """SELECT ref FROM inbox WHERE bill=? AND delivered IS NOT NULL
                   AND kind LIKE 'payment.%' ORDER BY delivered DESC,rowid DESC LIMIT 1""",
                (bid,),
            ).fetchone()
            if not candidate:
                c.execute("UPDATE checks SET due=NULL WHERE bill=?", (bid,))
                return
            remote = candidate[0]
        if not b["remote"]:
            b["remote"] = remote
        if not b["remote"]:
            s.error("Укажите ID платежа из кабинета продавца")
        if remote and remote != b["remote"]:
            s.error("ID не совпадает", 409)
        if job["until_at"] > s.now():
            if req:
                s.error("Сверка уже выполняется", 409)
            return
        c.execute(
            "UPDATE checks SET until_at=?,lease=? WHERE bill=?",
            (s.now() + 90, lease, bid),
        )
        log(c, b, "check.start", actor)
    failure = None
    started = time.monotonic_ns()
    try:
        status = pay.reconcile(b, cfg)
    except ERRORS as exc:
        failure = (
            "timeout"
            if isinstance(exc, OSError) or isinstance(exc.__cause__, OSError)
            else "mismatch"
        )
    elapsed = max(0, (time.monotonic_ns() - started) // 1000000)
    with s.db(True) as c:
        current = c.execute(
            "SELECT b.*,j.lease,j.tries FROM bills b JOIN checks j ON b.id=j.bill WHERE b.id=?",
            (bid,),
        ).fetchone()
        if not current or current["lease"] != lease:
            if req:
                s.error("Статус обновился. Повторите проверку", 409)
            return
        active = c.execute(
            "SELECT * FROM profiles WHERE name=? AND merchant=1", (current["name"],)
        ).fetchone()
        if pay.enabled(c, active).get(b["gateway"], ())[:2] != (b["mode"], b["store"]):
            failure = "store"
        if not failure:
            if current["remote"] and current["remote"] != b["remote"]:
                failure = "identity"
            elif (
                status != current["status"] and status not in ALLOWED[current["status"]]
            ):
                failure = "transition"
            elif c.execute(
                "SELECT 1 FROM bills WHERE id!=? AND gateway=? AND store=? AND remote=?",
                (bid, b["gateway"], b["store"], b["remote"]),
            ).fetchone():
                failure = "identity"
        if not failure and "_refund" in b:
            prior = c.execute(
                "SELECT amount FROM refunds WHERE bill=?", (bid,)
            ).fetchone()
            if prior and prior[0] > b["_refund"]:
                failure = "mismatch"
            else:
                c.execute(
                    "INSERT INTO refunds VALUES(?,?) ON CONFLICT(bill) DO UPDATE SET amount=excluded.amount",
                    (bid, b["_refund"]),
                )
        if not failure:
            c.execute("UPDATE bills SET remote=? WHERE id=?", (b["remote"], bid))
            if current["status"] != status:
                mark(c, b, status, actor)
            elif status == "paid":
                c.execute(
                    "UPDATE checks SET paid=coalesce(paid,?) WHERE bill=?",
                    (s.now(), bid),
                )
            if b["mode"] == "test" and status == "paid":
                c.execute(
                    "UPDATE vendors SET review=? WHERE gateway=?",
                    (s.now(), b["gateway"]),
                )
        else:
            status = current["status"]
            flag(
                c,
                bid,
                failure,
                (
                    "Ошибка сверки"
                    if failure != "transition"
                    else "Недопустимый переход из " + status
                ),
            )
            log(c, b, "check." + failure, actor)
        c.execute(
            """INSERT INTO gateway_metrics VALUES(?,?,?,1,?,?,?)
            ON CONFLICT(hour,gateway,mode) DO UPDATE SET calls=calls+1,
            errors=errors+excluded.errors,total_ms=total_ms+excluded.total_ms,
            peak_ms=max(peak_ms,excluded.peak_ms)""",
            (
                s.now() // 3600,
                b["gateway"],
                b["mode"],
                int(bool(failure)),
                elapsed,
                elapsed,
            ),
        )
        attempt = current["tries"] if not req else 0
        due = (
            None
            if (status in pay.FINAL and not (not req and failure == "timeout"))
            or attempt >= len(RETRIES)
            or (not current["remote"] and failure and (req or failure != "timeout"))
            else s.now() + RETRIES[attempt]
        )
        c.execute(
            """UPDATE checks SET due=?,tries=?,until_at=0,lease=NULL,
            checked=?,failures=CASE WHEN ? THEN failures+1 ELSE 0 END WHERE bill=?""",
            (due, attempt + 1, s.now(), int(bool(failure)), bid),
        )
    if failure and req:
        s.error(
            "Ответ не подтверждён. Проверьте заказ у провайдера.",
            409 if failure == "transition" else 502,
        )


def health(c):
    groups = rows(
        c,
        """SELECT b.name,b.gateway,b.mode,
      min(CASE WHEN b.status IN ('pending','unknown') THEN b.created END) oldest,
      max(CASE WHEN b.status IN ('pending','unknown') THEN j.failures ELSE 0 END) errors
      FROM bills b JOIN checks j ON b.id=j.bill WHERE b.gateway!='demo' GROUP BY 1,2,3""",
    )
    for g in groups:
        where = (g["name"], g["gateway"], g["mode"])
        for kind, active in [
            ("lag", g["oldest"] is not None and s.now() - g["oldest"] >= 900),
            ("api", g["errors"] > 0),
        ]:
            if active:
                c.execute(
                    "INSERT OR IGNORE INTO alerts(owner,gateway,mode,kind,opened) VALUES(?,?,?,?,?)",
                    (*where, kind, s.now()),
                )
            else:
                c.execute(
                    "UPDATE alerts SET closed=? WHERE owner=? AND gateway=? AND mode=? AND kind=? AND closed IS NULL",
                    (s.now(), *where, kind),
                )


def tick():
    from connectors import dispatch
    from services import maintenance

    with s.db(True) as c:
        maintenance(c)
        dispatch(c)
        health(c)
        jobs = rows(
            c,
            "SELECT bill FROM checks WHERE due<=? AND until_at<=? ORDER BY due LIMIT 8",
            s.now(),
            s.now(),
        )
    for j in jobs:
        verify(j["bill"])
    with s.db(True) as c:
        if jobs:
            health(c)
        c.execute("INSERT OR REPLACE INTO heartbeat VALUES(1,?)", (s.now(),))


async def worker():
    while True:
        try:
            await asyncio.to_thread(tick)
        except Exception as exc:
            logging.error("bank maintenance: %s", type(exc).__name__)
        await asyncio.sleep(15)


@router.post("/api/bills/{bid}/open")
def open_payment(req: Request, bid: str):
    with s.db(True) as c:
        n = s.user(c, req)
        p, _ = shop(c, n, "issue", req=req)
        b = c.execute(
            "SELECT * FROM bills WHERE id=? AND name=?", (bid, p["name"])
        ).fetchone()
        if (
            not b
            or not b["url"]
            or b["status"] != "pending"
            or s.now() >= b["created"] + pay.LINK_TTL
        ):
            s.error("Оплата недоступна", 404)
        if pay.enabled(c, p).get(b["gateway"], ())[:2] != (b["mode"], b["store"]):
            s.error("Профиль изменился", 409)
        record(c, b, "opened")
        return {"url": b["url"]}


class StatementRow(Input):
    order: str = Field(pattern="^[a-f0-9]{32}$")
    remote: str = Field(max_length=64)
    shop: str = Field(max_length=80)
    amount: int = Field(strict=True, gt=0)
    currency: str = Field(max_length=3)
    status: Literal["paid", "cancelled", "refunded", "partial_refund", "pending"]


class Statement(Input):
    provider: Literal["tbank", "yookassa"]
    mode: Literal["test", "live"]
    lines: list[StatementRow] = Field(min_length=1, max_length=500)


@router.post("/api/registry")
def compare(req: Request, d: Statement):
    with s.db(True) as c:
        n = s.user(c, req)
        p, _ = shop(c, n, "check", req=req)
        cfg = pay.enabled(c, p).get(d.provider)
        if not cfg or cfg[0] != d.mode:
            s.error("Нет такого подключения", 409)
        result = []
        seen = set()
        for x in d.lines:
            b = c.execute(
                "SELECT * FROM bills WHERE id=? AND name=? AND gateway=? AND mode=? AND store=?",
                (x.order, p["name"], d.provider, d.mode, cfg[1]),
            ).fetchone()
            if not b:
                s.error("Счёт не найден", 404)
            if x.order in seen:
                s.error("Дублирующийся заказ")
            seen.add(x.order)
            mismatches = [
                k
                for k, v in {
                    "currency": "RUB",
                    "shop": b["store"],
                    "amount": b["amount"],
                    "remote": b["remote"],
                    "status": b["status"],
                }.items()
                if getattr(x, k) != v
            ]
            if mismatches:
                flag(c, x.order, "mismatch", "Реестр · " + ", ".join(mismatches))
            result.append(dict(order=x.order, issues=mismatches))
        fingerprint = s.digest(d.model_dump_json() + json.dumps(result))
        if c.execute(
            "INSERT OR IGNORE INTO registers VALUES(?,?,?)",
            (p["name"], fingerprint, json.dumps(result)),
        ).rowcount:
            event(c, n, "registry.checked", fingerprint[:12], d.mode)
        return result


class Verdict(Input):
    reason: Literal["review", "dismiss", "escalate", "resolved"]


@router.post("/api/risk/{fid}")
def decide(req: Request, fid: int, d: Verdict):
    with s.db(True) as c:
        n = s.user(c, req)
        p, _ = shop(c, n, "check", req=req)
        row = c.execute(
            "SELECT b.* FROM flags f JOIN bills b ON b.id=f.bill WHERE f.id=? AND b.name=?",
            (fid, p["name"]),
        ).fetchone()
        if not row:
            s.error("Сигнал не найден", 404)
        c.execute(
            "UPDATE flags SET decision=?,reviewer=? WHERE id=?", (d.reason, n, fid)
        )
        log(c, row, "risk." + str(fid) + "." + d.reason, n)
        return {"ok": True}


@router.get("/api/risk/{fid}/replay")
def replay(req: Request, fid: int):
    with s.db() as c:
        p, _ = shop(c, s.user(c, req), "check", req=req)
        f = c.execute(
            "SELECT f.* FROM flags f JOIN bills b ON b.id=f.bill WHERE b.name=? AND f.id=?",
            (p["name"], fid),
        ).fetchone()
        if not f:
            s.error("Сигнал не найден", 404)
        return dict(
            rule=f["rule"],
            version=f["version"],
            match=evaluate(f["rule"], f["version"], json.loads(f["inputs"])),
        )


def report(c, p, day):
    owner = p["name"]
    start = int(dt.datetime.combine(day, dt.time(), tzinfo=dt.timezone.utc).timestamp())
    return dict(
        owner=owner,
        gateways=list(pay.enabled(c, p)),
        summary=rows(
            c,
            """SELECT b.gateway,b.mode,b.store,count(*) count,sum(b.net) total,sum(b.net IS NULL) unknown FROM sales b
         WHERE b.name=? AND b.paid>=? AND b.paid<? AND b.status IN ('paid','partial_refund') GROUP BY 1,2,3""",
            owner,
            start,
            start + 86400,
        ),
        funnel=rows(
            c,
            "SELECT gateway,mode,store,event,count(*) count FROM funnel f JOIN bills b ON b.id=f.bill WHERE name=? GROUP BY 1,2,3,4",
            owner,
        ),
        signals=rows(
            c,
            "SELECT f.id,f.rule,f.version,f.bill,f.decision,f.evidence,f.opened FROM flags f JOIN bills b ON b.id=f.bill WHERE b.name=? ORDER BY f.id DESC LIMIT 100",
            owner,
        ),
        alerts=rows(
            c, "SELECT * FROM alerts WHERE owner=? ORDER BY id DESC LIMIT 50", owner
        ),
        queue=rows(
            c,
            """SELECT b.id,b.gateway,b.mode,j.due,j.tries,j.failures,j.checked,? - b.created age FROM bills b JOIN checks j ON b.id=j.bill WHERE b.name=? AND b.status IN ('unknown','pending') AND b.gateway!='demo' ORDER BY b.created LIMIT 100""",
            s.now(),
            owner,
        ),
        traces=rows(
            c,
            "SELECT a.at,a.event,a.ref,a.environment FROM audit a JOIN bills b ON b.id=a.ref WHERE b.name=? ORDER BY a.id DESC LIMIT 100",
            owner,
        ),
    )
