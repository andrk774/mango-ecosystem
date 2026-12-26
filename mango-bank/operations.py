"""Merchant tasks and partner event delivery. No charging or money movement."""

import json

from fastapi import APIRouter, Request, Response
from pydantic import Field

import connectors
import payments
import store as s
from controls import Input, event, rows, shop

router = APIRouter()


@router.get("/health/worker")
def health_worker(response: Response):
    with s.db() as c:
        at = c.execute("SELECT max(at) FROM heartbeat").fetchone()[0]
        age = s.now() - at if at else None
        ok = age is not None and 0 <= age <= 180
        if not ok:
            response.status_code = 503
        return dict(status="ok" if ok else "stale", age_seconds=age)


class Line(Input):
    title: str = Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f]+$")
    quantity: int = Field(strict=True, gt=0, le=10000)
    price: int = Field(strict=True, gt=0, le=100000000)


class Cart(Input):
    lines: list[Line] = Field(min_length=1, max_length=50)
    discount: int = Field(strict=True, ge=0, le=100000000)
    delivery: int = Field(strict=True, ge=0, le=100000000)

    def validate_total(self, amount):
        subtotal = sum(line.quantity * line.price for line in self.lines)
        if (
            self.discount > subtotal
            or subtotal - self.discount + self.delivery != amount
        ):
            s.error("Перепроверьте состав, скидку и итог счёта")


def cart(c, bid):
    row = c.execute("SELECT details FROM itemization WHERE bill=?", (bid,)).fetchone()
    return json.loads(row[0]) if row else None


def sale(c, p, bid):
    row = c.execute(
        "SELECT * FROM sales WHERE id=? AND name=?", (bid, p["name"])
    ).fetchone()
    if not row:
        s.error("Счёт не найден", 404)
    return row


def details(c, p, bid, caps):
    b = sale(c, p, bid)
    issuance = c.execute(
        "SELECT number FROM fulfillment WHERE bill=?", (bid,)
    ).fetchone()
    payout = (
        c.execute("SELECT amount,fee FROM payouts WHERE bill=?", (bid,)).fetchone()
        if "finance" in caps
        else None
    )
    return dict(
        cart=cart(c, bid),
        net=b["net"],
        refund=b["refund"],
        number=issuance[0] if issuance else None,
        payout=dict(payout) if payout else None,
        difference=b["net"] - payout["fee"] - payout["amount"]
        if payout and b["net"] is not None
        else None,
    )


@router.post("/api/bills/{bid}/fulfill")
def fulfill(req: Request, bid: str):
    with s.db(True) as c:
        n = s.user(c, req)
        p, _ = shop(c, n, "check", req)
        b = sale(c, p, bid)
        prior = c.execute(
            "SELECT number FROM fulfillment WHERE bill=?", (bid,)
        ).fetchone()
        if prior:
            return dict(number=prior[0])
        if (
            b["status"] != "paid"
            or b["gateway"] != "demo"
            and (
                not b["remote"]
                or b["failures"]
                or b["lease"]
                or not b["checked"]
                or not 0 <= s.now() - b["checked"] <= 900
                or payments.enabled(c, p).get(b["gateway"], ())[:2]
                != (b["mode"], b["store"])
            )
        ):
            s.error("Сначала подтвердите оплату у провайдера", 409)
        number = c.execute(
            "INSERT INTO fulfillment(bill,actor,at) VALUES(?,?,?)", (bid, n, s.now())
        ).lastrowid
        event(c, n, "order.fulfilled", bid, b["mode"])
        return dict(number=number)


class Payout(Input):
    fee: int = Field(ge=0, le=100000000, strict=True)
    amount: int = Field(ge=0, le=100000000, strict=True)


@router.post("/api/bills/{bid}/payout")
def payout(req: Request, bid: str, d: Payout):
    with s.db(True) as c:
        n = s.user(c, req)
        p, caps = shop(c, n, "finance", req)
        b = sale(c, p, bid)
        if b["net"] is None or d.fee > b["amount"]:
            s.error("Уточните комиссию и сумму после возврата", 409)
        c.execute(
            """INSERT INTO payouts VALUES(?,?,?,?,?) ON CONFLICT(bill) DO UPDATE SET
         fee=excluded.fee,amount=excluded.amount,actor=excluded.actor,at=excluded.at""",
            (bid, d.fee, d.amount, n, s.now()),
        )
        event(c, n, "payout.reconciled", bid, b["mode"])
        return details(c, p, bid, caps)


@router.get("/api/attention")
def attention(req: Request):
    with s.db() as c:
        n = s.user(c, req)
        p, caps = shop(c, n, req=req)
        tickets = rows(
            c,
            """SELECT id,topic,due,coalesce(assignee,client) responsible FROM tickets
         WHERE closed IS NULL AND topic='payment' AND (client=? OR (assignee=? AND EXISTS
         (SELECT 1 FROM grants WHERE name=? AND role='agent' AND scope='payment'))) ORDER BY due""",
            n,
            n,
            n,
        )
        issues = []
        if "check" in caps:
            issues = rows(
                c,
                """SELECT b.id,b.name responsible,b.created,b.status,b.due,
                CASE WHEN b.status='partial_refund' THEN 'Нет суммы возврата'
                     WHEN b.failures>0 THEN 'Не пройдена сверка'
                     WHEN b.remote IS NULL THEN 'Нет номера у провайдера'
                     ELSE 'Провайдер не подтвердил итог' END reason
                FROM sales b WHERE name=? AND ((status='partial_refund' AND net IS NULL)
                  OR (gateway!='demo' AND status IN ('pending','unknown') AND created<=?)) ORDER BY created""",
                p["name"],
                s.now() - 900,
            )
            issues += rows(
                c,
                """SELECT d.bill id,p.owner responsible,d.created,d.due,
               'Нет подтверждения от '||p.partner||' · попыток '||d.tries reason
               FROM delivery d JOIN partners p ON d.bill=p.bill
               WHERE p.owner=? AND d.acked IS NULL AND (d.tries>1 OR d.due<=? AND d.tries>0 OR d.created<=?)""",
                p["name"],
                s.now(),
                s.now() - 900,
            )
        if "finance" in caps:
            issues += rows(
                c,
                """SELECT s.id,s.name responsible,p.at created,NULL due,'Расхождение выплаты' reason
             FROM sales s JOIN payouts p ON p.bill=s.id WHERE s.name=? AND s.net!=p.fee+p.amount""",
                p["name"],
            )
        return dict(tickets=tickets, issues=issues)


@router.post("/api/partner/events/claim")
def claim(req: Request):
    with s.db(True) as c:
        scope = connectors.partner(c, req)
        row = c.execute(
            """SELECT d.id,d.bill,d.status,d.created,p.external,b.amount,b.mode FROM delivery d
          JOIN partners p ON p.bill=d.bill JOIN bills b ON b.id=p.bill
          WHERE p.owner=? AND p.partner=? AND d.acked IS NULL AND d.due<=?
          AND NOT EXISTS(SELECT 1 FROM delivery prev WHERE prev.bill=d.bill AND prev.acked IS NULL AND prev.rowid<d.rowid)
          ORDER BY d.due,d.rowid LIMIT 1""",
            (*scope, s.now()),
        ).fetchone()
        if not row:
            return {"event": None}
        c.execute(
            "UPDATE delivery SET tries=tries+1,due=? WHERE id=?",
            (s.now() + 60, row["id"]),
        )
        return {"event": dict(row)}


@router.post("/api/partner/events/{eid}/ack")
def ack(req: Request, eid: str):
    with s.db(True) as c:
        scope = connectors.partner(c, req)
        if not c.execute(
            """UPDATE delivery SET acked=coalesce(acked,?) WHERE id=? AND tries>0
          AND bill IN (SELECT bill FROM partners WHERE owner=? AND partner=?)""",
            (s.now(), eid, *scope),
        ).rowcount:
            s.error("Нет полученного события", 404)
        return {"ok": True}
