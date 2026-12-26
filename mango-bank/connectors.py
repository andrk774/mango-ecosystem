"""Partner test orders and read-only status channels."""

import hmac
import json
import os
import re
import uuid
from fastapi import APIRouter, Request
from pydantic import Field
from controls import Input
import payments
import store as s

router = APIRouter()


class Order(Input):
    external: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$")
    amount: int = Field(strict=True, gt=0, le=100000000)
    title: str = Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f]+$")


def partner(c, req):
    auth = req.headers.get("authorization", "")
    if not s.SECURE or (s.HOME / "OFFLINE").exists() or not auth.startswith("Bearer "):
        s.error("Интеграция недоступна", 403)
    try:
        options = json.loads(os.getenv("BANK_PARTNERS_JSON") or "[]")
        if not isinstance(options, list):
            raise ValueError
        keys = set()
        match = None
        for item in options:
            token = item["token"]
            if (
                not re.fullmatch("[a-zA-Z0-9_-]{32,128}", token)
                or token in keys
                or item["partner"] not in ("travel", "bot")
                or not isinstance(item["owner"], str)
            ):
                raise ValueError
            keys.add(token)
            if hmac.compare_digest(auth[7:].encode(), token.encode()):
                match = (item["owner"], item["partner"])
    except (ValueError, TypeError, KeyError, RecursionError):
        s.error("Проверьте настройки интеграции", 503)
    if (
        not match
        or not c.execute(
            "SELECT 1 FROM profiles WHERE name=? AND merchant=1", (match[0],)
        ).fetchone()
    ):
        s.error("Интеграция недоступна", 403)
    return match


def lookup(c, scope, external):
    return c.execute(
        """SELECT b.id,b.amount,b.title,b.status,b.mode,p.external FROM bills b JOIN partners p ON b.id=p.bill
    WHERE b.name=p.owner AND p.owner=? AND p.partner=? AND p.external=? AND b.gateway='demo'""",
        (*scope, external),
    ).fetchone()


@router.post("/api/partner/orders")
def create(req: Request, d: Order):
    from settlement import register

    with s.db(True) as c:
        scope = partner(c, req)
        prior = lookup(c, scope, d.external)
        if prior:
            if (prior["title"], prior["amount"]) != (d.title, d.amount):
                s.error("Номер занят другим заказом", 409)
            return dict(prior)
        bid = uuid.uuid4().hex
        c.execute(
            """INSERT INTO bills(id,name,k,amount,title,gateway,mode,store,status,created)
            VALUES(?,?,?,?,?,'demo','demo','','pending',?)""",
            (bid, scope[0], "partner-" + bid, d.amount, d.title, s.now()),
        )
        c.execute("INSERT INTO partners VALUES(?,?,?,?)", (*scope, d.external, bid))
        result = dict(lookup(c, scope, d.external))
        register(c, {**result, "gateway": "demo"}, "partner." + scope[1])
        return result


@router.get("/api/partner/orders/{external}")
def status(req: Request, external: str):
    with s.db() as c:
        row = lookup(c, partner(c, req), external)
        if not row:
            s.error("Заказ не найден", 404)
        return dict(row)


def return_config(c, bid, cfg):
    token = s.token()
    c.execute(
        "INSERT INTO receipts VALUES(?,?,?)", (s.digest(token), bid, s.now() + 86400)
    )
    # The browser fragment is not part of the GET request or the server access log.
    return (*cfg[:3], cfg[3] + "#" + token)


class Receipt(Input):
    token: str = Field(pattern="^[a-zA-Z0-9_-]{43}$")


@router.post("/api/receipt")
def receipt(d: Receipt):
    with s.db() as c:
        r = c.execute(
            """SELECT amount,gateway,mode,status,checked FROM receipts r JOIN bills b ON b.id=r.bill
          JOIN checks j ON j.bill=b.id WHERE r.token=? AND expires>?""",
            (s.digest(d.token), s.now()),
        ).fetchone()
        if not r:
            s.error("Срок просмотра истёк", 404)
        return dict(r)


@router.post("/hooks/yookassa/{key}")
def webhook(key: str, payload: dict):
    secret = os.getenv("BANK_YOOKASSA_HOOK", "")
    if (
        not s.SECURE
        or (s.HOME / "OFFLINE").exists()
        or not re.fullmatch("[a-zA-Z0-9_-]{32,128}", secret)
        or not hmac.compare_digest(key.encode(), secret.encode())
    ):
        s.error("Недоступно", 404)
    kind = payload.get("event")
    if payload.get("type") != "notification" or kind not in (
        "payment.succeeded",
        "payment.canceled",
        "payment.waiting_for_capture",
        "refund.succeeded",
    ):
        return {"ok": True}
    try:
        obj = payload["object"]
        ref = obj["id"]
        refund = kind == "refund.succeeded"
        remote = obj["payment_id"] if refund else ref
        payments.ensure(
            all(
                isinstance(i, str) and re.fullmatch("[a-zA-Z0-9-]{1,64}", i)
                for i in [remote, ref]
            )
        )
        payments.ensure(obj["status"] == kind.split(".")[1])
        with s.db(True) as c:
            if refund:
                records = c.execute(
                    "SELECT * FROM bills WHERE gateway='yookassa' AND remote=?",
                    (remote,),
                ).fetchall()
                payments.ensure(len(records) == 1)
                row = dict(records[0])
                amount = obj["amount"]
                payments.ensure(
                    amount["currency"] == "RUB"
                    and re.fullmatch("[0-9]{1,9}[.][0-9]{2}", amount["value"])
                    and 0 < int(amount["value"].replace(".", "")) <= row["amount"]
                )
            else:
                bid = obj["metadata"]["order_id"]
                payments.ensure(isinstance(bid, str))
                record = c.execute(
                    "SELECT * FROM bills WHERE id=? AND gateway='yookassa'", (bid,)
                ).fetchone()
                payments.ensure(record is not None)
                row = dict(record)
                payments.validate_remote(row, obj, (row["mode"], row["store"]))
            # Only a hint. The authoritative read is always made with local credentials.
            if row["status"] not in ("cancelled", "refunded"):
                c.execute(
                    "INSERT OR IGNORE INTO inbox(bill,kind,ref,received) VALUES(?,?,?,?)",
                    (row["id"], kind, ref, s.now()),
                )
    except (KeyError, ValueError, TypeError, payments.Unverified):
        return {"ok": True}
    return {"ok": True}


def dispatch(c):
    # Atomically hand off to the existing durable polling queue, never a checkout.
    for item in c.execute(
        """SELECT i.*,b.remote FROM inbox i JOIN checks j USING(bill)
              JOIN bills b ON b.id=i.bill WHERE delivered IS NULL AND until_at<=? AND (b.remote IS NOT NULL OR b.created<=?)
              ORDER BY received LIMIT 32""",
        (s.now(), s.now() - 60),
    ).fetchall():
        if (
            not item["remote"]
            or item["kind"] == "refund.succeeded"
            or item["remote"] == item["ref"]
        ):
            c.execute(
                "UPDATE checks SET due=?,tries=0 WHERE bill=?", (s.now(), item["bill"])
            )
        c.execute(
            "UPDATE inbox SET delivered=? WHERE bill=? AND kind=? AND ref=?",
            (s.now(), item["bill"], item["kind"], item["ref"]),
        )
