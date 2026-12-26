"""Personal planning. Transfers between wallets never post to income/expense."""

import calendar
import datetime as dt
import json
import sqlite3
import uuid
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field

import store as s
from controls import Input, event, rows
from personal import today

router = APIRouter()


class Wallet(Input):
    title: str = Field(min_length=1, max_length=40)
    opening: int = Field(strict=True, ge=0, le=1000000000)


@router.get("/api/wallets")
def wallets(req: Request):
    with s.db() as c:
        return rows(
            c,
            "SELECT id,title,balance FROM balances WHERE owner=? ORDER BY id",
            s.user(c, req),
        )


@router.post("/api/wallets")
def add(req: Request, d: Wallet):
    with s.db(True) as c:
        n = s.user(c, req)
        try:
            return dict(
                id=c.execute(
                    "INSERT INTO wallets(owner,title,opening) VALUES(?,?,?)",
                    (n, d.title, d.opening),
                ).lastrowid
            )
        except sqlite3.IntegrityError:
            s.error("Уже есть кошелёк с таким названием", 409)


class Move(Input):
    key: uuid.UUID
    src: int = Field(strict=True, gt=0, lt=2**63)
    dst: int = Field(strict=True, gt=0, lt=2**63)
    amount: int = Field(strict=True, gt=0, le=1000000000)


@router.post("/api/wallets/move")
def move(req: Request, d: Move):
    with s.db(True) as c:
        n = s.user(c, req)
        key = (n, str(d.key))
        terms = (d.src, d.dst, d.amount)
        old = c.execute(
            "SELECT src,dst,amount FROM moves WHERE owner=? AND k=?", key
        ).fetchone()
        if old:
            if tuple(old) != terms:
                s.error("Условия изменились", 409)
        else:
            accounts = dict(
                c.execute(
                    "SELECT id,balance FROM balances WHERE owner=? AND id IN (?,?)",
                    (n, d.src, d.dst),
                )
            )
            if len(accounts) != 2:
                s.error("Нужны два своих кошелька")
            if accounts[d.src] < d.amount:
                s.error("В кошельке недостаточно средств", 409)
            c.execute("INSERT INTO moves VALUES(?,?,?,?,?,?)", (*key, *terms, s.now()))
        return dict(key=d.key)


class Daily(Input):
    payday: dt.date
    reserve: int = Field(strict=True, ge=0, le=1000000000)


@router.post("/api/daily")
def daily(req: Request, d: Daily):
    start = today()
    days = (d.payday - start).days
    if not 1 <= days <= 366:
        s.error("До следующего дохода должно быть от 1 до 366 дней")
    with s.db() as c:
        n = s.user(c, req)
        balance = c.execute(
            "SELECT sum(balance) FROM balances WHERE owner=?", (n,)
        ).fetchone()[0]
        if balance is None:
            s.error("Укажите остаток хотя бы одного кошелька")
        items = []
        for r in rows(
            c, "SELECT * FROM plans WHERE owner=? AND day<?", n, str(d.payday)
        ):
            when = dt.date.fromisoformat(r["day"])
            while when < d.payday:
                if when >= start or r["kind"] == "obligation":
                    items.append(dict(title=r["title"], day=when, amount=r["amount"]))
                if r["kind"] != "subscription":
                    break
                year = when.year + when.month // 12
                month = when.month % 12 + 1
                when = dt.date(
                    year, month, min(r["anchor"], calendar.monthrange(year, month)[1])
                )
        free = balance - d.reserve - sum(r["amount"] for r in items)
        return dict(
            balance=balance,
            reserve=d.reserve,
            items=sorted(items, key=lambda r: r["day"]),
            free=free,
            days=days,
            daily=max(0, free) // days,
        )


def signature(entry):
    return s.digest(
        json.dumps([entry[k] for k in ("day", "title", "category", "amount")])
    )


class Undo(Input):
    confirm: str = Field(default="", max_length=64)
    edits: Literal["keep", "delete"] | None = None


@router.post("/api/imports/{batch}/undo")
def undo(req: Request, batch: str, d: Undo):
    with s.db(True) as c:
        n = s.user(c, req)
        if not c.execute(
            "SELECT 1 FROM batches WHERE name=? AND fingerprint=?", (n, batch)
        ).fetchone():
            s.error("Импорт не найден", 404)
        entries = rows(
            c,
            """SELECT e.*,o.signature FROM entries e LEFT JOIN originals o ON o.entry=e.id
         WHERE e.name=? AND e.batch=? ORDER BY e.id""",
            n,
            batch,
        )
        edited = [e for e in entries if signature(e) != e["signature"]]
        digest = s.digest(json.dumps([n, batch, entries], sort_keys=True))
        if not d.confirm:
            return dict(confirm=digest, count=len(entries), edited=edited)
        if d.confirm != digest or (edited and not d.edits):
            s.error("Проверьте изменённые записи ещё раз", 409)
        if d.edits == "keep":
            c.executemany(
                "UPDATE entries SET batch=NULL WHERE id=?", [(e["id"],) for e in edited]
            )
            c.executemany(
                "DELETE FROM originals WHERE entry=?", [(e["id"],) for e in edited]
            )
        deleted = c.execute(
            "DELETE FROM entries WHERE name=? AND batch=?", (n, batch)
        ).rowcount
        c.execute("DELETE FROM imports WHERE owner=? AND batch=?", (n, batch))
        c.execute("DELETE FROM batches WHERE name=? AND fingerprint=?", (n, batch))
        event(c, n, "journal.undo")
        return dict(deleted=deleted)


def needs_pause(c, n, d):
    return (
        d.amount >= 8000000
        and not c.execute(
            "SELECT 1 FROM ledger WHERE name=? AND counterparty=? AND amount<0 AND abs(amount)>=8000000",
            (n, d.recipient),
        ).fetchone()
    )


def hold(c, n, d):
    key = str(d.key)
    fp = s.digest(d.model_dump_json())
    prior = c.execute("SELECT * FROM holds WHERE owner=? AND k=?", (n, key)).fetchone()
    if prior:
        if (
            prior["state"] != "waiting"
            or prior["fingerprint"] != fp
            or prior["expires"] <= s.now()
        ):
            s.error("Заявка закрыта или изменена", 409)
        return prior["id"]
    if needs_pause(c, n, d):
        pid = uuid.uuid4().hex
        c.execute(
            "INSERT INTO holds VALUES(?,?,?,?,?,?,?,?,?,'waiting')",
            (
                pid,
                n,
                key,
                fp,
                d.recipient,
                d.amount,
                d.note,
                s.now() + 60,
                s.now() + 900,
            ),
        )
        return pid


@router.get("/api/holds")
def pending(req: Request):
    with s.db() as c:
        return dict(
            now=s.now(),
            items=rows(
                c,
                "SELECT id,recipient,amount,note,ready,expires FROM holds WHERE owner=? AND state='waiting' AND expires>? ORDER BY ready",
                s.user(c, req),
                s.now(),
            ),
        )
