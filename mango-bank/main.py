import asyncio
import contextlib
import csv
import datetime as dt
import io
import json
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

import assistant
import business
import connectors
import controls as ctl
import family
import handbook
import identity
import insights
import journal
import operations
import payment_prefs
import payments
import personal
import planning
import services
import settlement
import store as s

BASE = Path(__file__).parent


@asynccontextmanager
async def lifespan(app):
    payments.validate_environment()
    s.setup()
    task = asyncio.create_task(settlement.worker())
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
for routes in (
    identity.router,
    ctl.router,
    settlement.router,
    services.router,
    journal.router,
    personal.router,
    payment_prefs.router,
    business.router,
    connectors.router,
    operations.router,
    planning.router,
    family.router,
    insights.router,
    assistant.router,
):
    app.include_router(routes)
app.mount("/static", StaticFiles(directory=BASE / "public"), name="assets")


@app.middleware("http")
async def guard(req, call_next):
    if req.method not in ("GET", "HEAD"):
        headers = req.headers
        try:
            origin = headers.get("origin")
            valid = not origin or (
                urlsplit(origin).netloc.lower() == headers["host"].lower()
                and urlsplit(origin).scheme == ("https" if s.SECURE else "http")
            )
            size = int(headers["content-length"])
        except (KeyError, ValueError):
            valid = False
        if (
            not valid
            or (
                headers.get("x-mango") != "1"
                and not req.url.path.startswith("/hooks/yookassa/")
            )
            or "transfer-encoding" in headers
            or headers.get("sec-fetch-site") == "cross-site"
        ):
            return JSONResponse({"detail": "Запрос отклонён"}, 403)
        if not 0 <= size <= (4194304 if req.url.path == "/api/import" else 1048576):
            return JSONResponse({"detail": "Слишком большой запрос"}, 413)
    resp = await call_next(req)
    resp.headers["Cache-Control"] = "no-store"
    resp.headers["Referrer-Policy"] = "no-referrer"
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Content-Security-Policy"] = (
        "default-src 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; style-src 'self'; connect-src 'self'"
    )
    return resp


@app.exception_handler(ValueError)
async def rejected(req, exc):
    return JSONResponse({"detail": "Проверьте формат данных"}, 400)


@app.exception_handler(RequestValidationError)
async def invalid(req, exc):
    return JSONResponse({"detail": "Проверьте длину и формат полей"}, 422)


@app.get("/")
def index():
    return FileResponse(BASE / "index.html")


@app.get("/health")
def health():
    with s.db() as c:
        c.execute("SELECT 1 FROM profiles LIMIT 1")
    return dict(status="ok", version=handbook.VERSION)


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Input):
    name: str = Field(max_length=40)
    password: str = Field(max_length=128)


@app.post("/api/login")
def login(req: Request, d: Login, res: Response):
    raw = s.login(d.name.lower().strip(), d.password, req.client.host)
    s.cookie(res, raw)
    return {"ok": True}


@app.post("/api/logout")
def logout(req: Request, res: Response):
    with s.db(True) as c:
        c.execute(
            "DELETE FROM sessions WHERE hash=?",
            (s.digest(req.cookies.get(s.COOKIE, "")),),
        )
    res.delete_cookie(s.COOKIE, secure=s.SECURE)
    return {"ok": True}


def rows(c, sql, *args):
    return [dict(r) for r in c.execute(sql, args)]


def today():
    return dt.datetime.now(dt.timezone.utc).date().isoformat()


def profile(c, name):
    return c.execute("SELECT * FROM profiles WHERE name=?", (name,)).fetchone()


def merchant(c, req, cap="read"):
    return ctl.shop(c, s.user(c, req), cap, req=req)[0]


def categories(c, table, name, month):
    return rows(
        c,
        f"SELECT category,-sum(amount) amount FROM {table} WHERE name=? AND substr(day,1,7)=? AND amount<0 GROUP BY category ORDER BY amount DESC",
        name,
        month,
    )


def period(raw):
    if not raw:
        return today()[:7]
    if dt.date.fromisoformat(raw + "-01").isoformat()[:7] != raw:
        s.error("Проверьте месяц")
    return raw


def clean(label, size=80):
    text = label.strip()
    if not text or len(text) > size or any(ord(ch) < 32 for ch in text):
        s.error("Проверьте текст и длину поля")
    return text


def public_bill(b):
    expires = b["created"] + payments.LINK_TTL
    result = {
        k: b[k]
        for k in (
            "id",
            "amount",
            "title",
            "mode",
            "gateway",
            "created",
            "status",
            "url",
        )
    }

    if b["url"]:
        result["expires"] = expires
        result["domain"] = urlsplit(b["url"]).hostname
        if b["status"] != "pending" or s.now() >= expires:
            result["url"] = None
    return result


@app.get("/api/state")
def state(req: Request, month: str = ""):
    m = period(month)
    with s.db() as c:
        n = s.user(c, req)
        p = profile(c, n)
        owner, caps = ctl.shop(c, n, req=req)
        opts = payments.enabled(c, owner)
        contacts = rows(
            c,
            """SELECT name,label FROM profiles WHERE name<>? AND example=? AND
            (example=1 OR name IN (SELECT counterparty FROM ledger WHERE name=?)) ORDER BY label LIMIT 6""",
            n,
            p["example"],
            n,
        )
        return dict(
            user={**dict(p), "merchant": bool(owner)},
            owner=owner["name"] if owner else None,
            **personal.summary(c, n),
            shops=[
                dict(
                    name=k,
                    label=x["label"],
                    rights=sorted(r),
                    modes=sorted(set(v[0] for v in payments.enabled(c, x).values())),
                )
                for k, (x, r) in ctl.shops(c, n).items()
            ],
            rights=sorted(caps),
            roles=ctl.roles(c, n),
            preferences=ctl.preference(c, n),
            notices=rows(
                c, "SELECT * FROM notices WHERE owner=? ORDER BY id DESC LIMIT 8", n
            ),
            today=today(),
            month=m,
            contacts=contacts,
            balance=c.execute(
                "SELECT sum(amount) FROM ledger WHERE name=?", (n,)
            ).fetchone()[0],
            history=rows(
                c,
                "SELECT * FROM ledger WHERE name=? AND substr(day,1,7)=? ORDER BY day DESC,id DESC LIMIT 500",
                n,
                m,
            ),
            expenses=categories(c, "ledger", n, m),
            entries=rows(
                c,
                "SELECT id,day,amount,category,title FROM entries WHERE name=? AND substr(day,1,7)=? ORDER BY day DESC,id DESC LIMIT 500",
                n,
                m,
            ),
            totals=dict(
                c.execute(
                    "SELECT coalesce(sum(max(amount,0)),0) income,coalesce(-sum(min(amount,0)),0) spent,count(*) count FROM entries WHERE name=? AND substr(day,1,7)=?",
                    (n, m),
                ).fetchone()
            ),
            personal=categories(c, "entries", n, m),
            budgets=rows(
                c,
                "SELECT category,amount FROM budgets WHERE name=? AND month=? ORDER BY category",
                n,
                m,
            ),
            gateways={k: v[0] for k, v in opts.items()},
            bills=(
                [
                    (
                        public_bill(b)
                        if "issue" in caps
                        and opts.get(b["gateway"], ())[:2] == (b["mode"], b["store"])
                        else {**public_bill(b), "url": None}
                    )
                    for b in c.execute(
                        "SELECT * FROM bills WHERE name=? ORDER BY rowid DESC LIMIT 100",
                        (owner["name"],),
                    )
                ]
                if owner
                else []
            ),
        )


class Card(Input):
    frozen: bool = Field(strict=True)


@app.post("/api/card")
def freeze(req: Request, d: Card):
    with s.db(True) as c:
        c.execute(
            "UPDATE profiles SET frozen=? WHERE name=?", (d.frozen, s.user(c, req))
        )
    return {"ok": True}


class Transfer(Input):
    key: uuid.UUID
    recipient: str = Field(pattern="^[a-z][a-z0-9_.-]{1,39}$")
    amount: int = Field(strict=True, gt=0, le=100000000)
    note: str = Field(default="", max_length=80)


def party(c, who, d):
    target = profile(c, d.recipient)
    if not target or target["example"] != who["example"]:
        s.error("Получатель не найден", 404)
    if target["name"] == who["name"]:
        s.error("Выберите другого получателя")
    if who["frozen"]:
        s.error("Демо-карта заморожена", 409)
    balance = c.execute(
        "SELECT sum(amount) FROM ledger WHERE name=?", (who["name"],)
    ).fetchone()[0]
    if balance < d.amount:
        s.error("Недостаточно демо-средств", 409)
    return target


@app.post("/api/transfer/preview")
def preview(req: Request, d: Transfer):
    with s.db() as c:
        target = party(c, profile(c, s.user(c, req)), d)
        return dict(
            label=target["label"],
            recipient=target["name"],
            helper=guardian(c, s.user(c, req)),
            pause=planning.needs_pause(c, s.user(c, req), d),
        )


@app.post("/api/transfer")
def transfer(req: Request, d: Transfer):
    key = str(d.key)
    fingerprint = s.digest(d.model_dump_json())
    with s.db(True) as c:
        n = s.user(c, req)
        old = c.execute("SELECT * FROM sent WHERE name=? AND k=?", (n, key)).fetchone()
        if old:
            if old["fingerprint"] != fingerprint:
                s.error("Запрос уже использован", 409)
            return {"tx": old["tx"]}
        prior = c.execute(
            "SELECT * FROM permissions WHERE owner=? AND k=?", (n, key)
        ).fetchone()
        if prior:
            if (
                prior["fingerprint"] != fingerprint
                or prior["state"] != "pending"
                or prior["expires"] <= s.now()
            ):
                s.error("Запрос завершён или изменён", 409)
            return {"pending": prior["id"]}
        party(c, profile(c, n), d)
        pid = planning.hold(c, n, d)
        if pid:
            return {"hold": pid}
        return complete_transfer(c, n, d)


class Decision(Input):
    action: Literal["cancel", "confirm"]


@app.post("/api/holds/{pid}")
def decide_hold(req: Request, pid: str, d: Decision):
    with s.db(True) as c:
        n = s.user(c, req)
        h = c.execute(
            "SELECT * FROM holds WHERE owner=? AND id=? AND state='waiting' AND expires>?",
            (n, pid, s.now()),
        ).fetchone()
        if not h:
            s.error("Заявка не найдена или закрыта", 404)
        c.execute("UPDATE holds SET state=? WHERE id=?", (d.action, pid))
        if d.action == "cancel":
            return {"cancelled": True}
        if s.now() < h["ready"]:
            s.error("Время на отмену ещё не истекло", 409)
        return complete_transfer(
            c,
            n,
            Transfer(
                key=h["k"], recipient=h["recipient"], amount=h["amount"], note=h["note"]
            ),
        )


def complete_transfer(c, n, d):
    key = str(d.key)
    fingerprint = s.digest(d.model_dump_json())
    helper = guardian(c, n)
    if helper:
        party(c, profile(c, n), d)
        pid = uuid.uuid4().hex
        c.execute(
            "INSERT INTO permissions VALUES(?,?,?,?,?,?,?,?,?,'pending')",
            (
                pid,
                n,
                helper,
                key,
                fingerprint,
                d.recipient,
                d.amount,
                d.note,
                s.now() + 86400,
            ),
        )
        return {"pending": pid}
    return execute_transfer(c, n, d)


def execute_transfer(c, n, d):
    key = str(d.key)
    fingerprint = s.digest(d.model_dump_json())
    who = profile(c, n)
    target = party(c, who, d)
    tx = uuid.uuid4().hex
    day = today()
    c.execute("INSERT INTO sent VALUES(?,?,?,?)", (n, key, fingerprint, tx))
    for owner, peer, amount in [
        (n, target, -d.amount),
        (d.recipient, who, d.amount),
    ]:
        title = peer["label"] + (" · " + clean(d.note) if d.note.strip() else "")
        c.execute(
            "INSERT INTO ledger(tx,name,counterparty,amount,title,day,category) VALUES(?,?,?,?,?,?,'Переводы')",
            (tx, owner, peer["name"], amount, title, day),
        )
    return {"tx": tx}


def guardian(c, n):
    row = c.execute("SELECT helper FROM guardians WHERE owner=?", (n,)).fetchone()
    return row[0] if row else None


class Guardian(Input):
    helper: str = Field(max_length=40)


@app.post("/api/guardian")
def set_guardian(req: Request, d: Guardian):
    with s.db(True) as c:
        n = s.user(c, req)
        ctl.require_fresh(c, req)
        if d.helper:
            other = profile(c, d.helper)
            if (
                not other
                or d.helper == n
                or other["example"] != profile(c, n)["example"]
            ):
                s.error("Выберите другого пользователя этого контура")
        if d.helper != guardian(c, n):
            c.execute(
                "UPDATE permissions SET state='revoked' WHERE owner=? AND state='pending'",
                (n,),
            )
            c.execute("DELETE FROM guardians WHERE owner=?", (n,))
            if d.helper:
                c.execute("INSERT INTO guardians VALUES(?,?)", (n, d.helper))
            ctl.event(c, n, "helper.changed")
        return {"ok": True}


@app.get("/api/guardian")
def requests(req: Request):
    with s.db() as c:
        n = s.user(c, req)
        return dict(
            helper=guardian(c, n),
            incoming=rows(
                c,
                """SELECT id,owner,recipient,amount,expires FROM permissions
            WHERE helper=? AND state='pending' AND expires>? ORDER BY expires""",
                n,
                s.now(),
            ),
            outgoing=rows(
                c,
                """SELECT id,helper,recipient,amount,expires,
            CASE WHEN state='pending' AND expires<=? THEN 'expired' ELSE state END state
            FROM permissions WHERE owner=? ORDER BY rowid DESC LIMIT 30""",
                s.now(),
                n,
            ),
        )


class Approval(Input):
    decision: Literal["allow", "deny", "cancel"]


@app.post("/api/guardian/{pid}")
def decide_transfer(req: Request, pid: str, d: Approval):
    with s.db(True) as c:
        n = s.user(c, req)
        r = c.execute(
            "SELECT * FROM permissions WHERE id=? AND state='pending' AND expires>?",
            (pid, s.now()),
        ).fetchone()
        role = "owner" if d.decision == "cancel" else "helper"
        if not r or n != r[role] or guardian(c, r["owner"]) != r["helper"]:
            s.error("Запрос недоступен", 404)
        if d.decision == "allow":
            order = Transfer(
                key=r["k"], recipient=r["recipient"], amount=r["amount"], note=r["note"]
            )
            execute_transfer(c, r["owner"], order)
        c.execute("UPDATE permissions SET state=? WHERE id=?", (d.decision, pid))
        ctl.event(c, n, "helper." + d.decision, pid, "demo")
        return {"ok": True}


class Entry(Input):
    day: dt.date
    title: str
    category: str
    amount: int = Field(strict=True, ge=-1000000000, le=1000000000)


def normalize(e):
    if not e.amount:
        s.error("Нужна ненулевая сумма")
    return dict(
        day=e.day.isoformat(),
        title=clean(e.title),
        category=clean(e.category, 32),
        amount=e.amount,
    )


def insert(c, n, e, batch=None):
    cur = c.execute(
        "INSERT INTO entries(name,day,title,category,amount,batch) VALUES(?,?,?,?,?,?)",
        (n, e["day"], e["title"], e["category"], e["amount"], batch),
    )

    if batch:
        c.execute(
            "INSERT INTO originals VALUES(?,?)", (cur.lastrowid, planning.signature(e))
        )


@app.post("/api/entries/{id}/edit")
def edit_entry(req: Request, id: int, d: Entry):
    values = normalize(d)
    with s.db(True) as c:
        if not c.execute(
            "UPDATE entries SET day=:day,title=:title,category=:category,amount=:amount WHERE name=:name AND id=:id",
            dict(values, name=s.user(c, req), id=id),
        ).rowcount:
            s.error("Запись не найдена", 404)
        return {"ok": True}


@app.post("/api/entries")
def add(req: Request, d: Entry):
    with s.db(True) as c:
        insert(c, s.user(c, req), normalize(d))
    return {"ok": True}


@app.post("/api/entries/{id}/delete")
def remove(req: Request, id: int):
    with s.db(True) as c:
        if not c.execute(
            "DELETE FROM entries WHERE name=? AND id=?", (s.user(c, req), id)
        ).rowcount:
            s.error("Запись не найдена", 404)
    return {"ok": True}


class Budget(Input):
    month: str
    category: str
    amount: int = Field(strict=True, ge=0, le=1000000000)


@app.post("/api/budgets")
def budget(req: Request, d: Budget):
    with s.db(True) as c:
        args = (s.user(c, req), period(d.month), clean(d.category, 32))
        c.execute("DELETE FROM budgets WHERE name=? AND month=? AND category=?", args)
        if d.amount:
            c.execute("INSERT INTO budgets VALUES(?,?,?,?)", (*args, d.amount))
    return {"ok": True}


class Upload(Input):
    text: str = Field(max_length=200000)
    confirm: str = ""
    overlap: Literal["skip", "keep"] | None = None


@app.post("/api/import")
def upload(req: Request, d: Upload):
    import re

    with s.db() as c:
        s.user(c, req)
    items = []
    line_numbers = []
    try:
        reader = csv.reader(
            io.StringIO(d.text.lstrip("\ufeff")), delimiter=";", strict=True
        )
        if next(reader, None) != ["date", "description", "amount", "category"]:
            s.error(
                "Ожидаются столбцы date, description, amount, category через точку с запятой"
            )
        for fields in reader:
            if not fields:
                continue
            line_numbers.append(reader.line_num)
            if len(fields) != 4:
                s.error("Нужно четыре поля с разделителем ;")
            day, title, amount, cat = fields
            try:
                date = dt.date.fromisoformat(day)
            except ValueError:
                s.error("Нужна корректная дата в формате ГГГГ-ММ-ДД")
            if not re.fullmatch(r"-?[0-9]{1,8}([.,][0-9]{1,2})?", amount):
                s.error("Проверьте сумму и количество знаков после запятой")
            rub, _, kop = amount.lstrip("-").replace(",", ".").partition(".")
            cents = (int(rub) * 100 + int(kop.ljust(2, "0"))) * (
                -1 if amount.startswith("-") else 1
            )
            items.append(
                normalize(
                    Entry(
                        day=date,
                        title=title,
                        amount=cents,
                        category=cat,
                    )
                )
            )
            if len(items) > 500:
                s.error("Допустимо до 500 операций")
    except HTTPException as exc:
        s.error(f"Строка {reader.line_num}. {exc.detail}")
    except ValueError:
        s.error(f"Строка {reader.line_num}. Проверьте предел суммы")
    except csv.Error:
        s.error(f"Строка {reader.line_num}. Проверьте кавычки и длину поля")
    if not items:
        s.error("В файле нет операций")
    batch = s.digest(json.dumps(items, sort_keys=True))
    with s.db(True) as c:
        n = s.user(c, req)
        if c.execute(
            "SELECT 1 FROM batches WHERE name=? AND fingerprint=?", (n, batch)
        ).fetchone():
            s.error("Эта выписка уже загружена", 409)
        matches = journal.overlap(c, n, items)
        fingerprint = s.digest(n + batch + json.dumps(matches))
        if not d.confirm:
            return dict(
                duplicates=[dict(items[i], line=line_numbers[i]) for i in matches],
                count=len(items),
                sample=items[:5],
                total=sum(e["amount"] for e in items),
                fingerprint=fingerprint,
            )
        if d.confirm != fingerprint:
            s.error("Выписка изменилась", 409)
        if matches and not d.overlap:
            s.error("Выберите действие для совпадающих операций", 409)
        kept = [
            x for i, x in enumerate(items) if d.overlap != "skip" or i not in matches
        ]
        if not kept:
            s.error("Все строки уже есть в журнале", 409)
        c.execute("INSERT INTO batches VALUES(?,?)", (n, batch))
        c.execute(
            "INSERT INTO imports VALUES(?,?,?,?,?,?,?)",
            (
                n,
                batch,
                s.now(),
                len(matches),
                len(items) - len(kept),
                len(kept),
                sum(e["amount"] for e in kept),
            ),
        )
        for e in kept:
            insert(c, n, e, batch)
        ctl.track(c, n, "import")
        ctl.event(c, n, "journal.import")
    return {"month": max(e["day"] for e in kept)[:7], "imported": len(kept)}


@app.get("/api/export")
def export(req: Request, month: str, category: str = ""):
    def safe(v):
        return "'" + v if v.startswith(("=", "+", "-", "@")) else v

    m = period(month)
    out = io.StringIO()
    writer = csv.writer(out, delimiter=";")
    writer.writerow(["date", "description", "amount", "category"])
    with s.db(True) as c:
        n = s.user(c, req)
        ctl.event(c, n, "journal.export")
        for e in c.execute(
            "SELECT * FROM entries WHERE name=? AND substr(day,1,7)=? AND (?='' OR category=?) ORDER BY day,id",
            (n, m, category, category),
        ):
            writer.writerow(
                [
                    e["day"],
                    safe(e["title"]),
                    ("-" if e["amount"] < 0 else "") + payments.value(abs(e["amount"])),
                    safe(e["category"]),
                ]
            )
    return Response(
        out.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={
            "Content-Disposition": f'attachment; filename="mango-{m}-{today()}.csv"'
        },
    )


class Invoice(Input):
    cart: operations.Cart | None = None
    key: uuid.UUID
    title: str = Field(min_length=1, max_length=80)
    amount: int = Field(strict=True, gt=0, le=100000000)
    gateway: Literal["demo", "yookassa", "tbank"]
    mode: Literal["demo", "test", "live"]
    confirm_live: bool = Field(default=False, strict=True)


def owned(c, p, bid):
    row = c.execute(
        "SELECT * FROM bills WHERE id=? AND name=?", (bid, p["name"])
    ).fetchone()
    if not row:
        s.error("Счёт не найден", 404)
    return dict(row)


@app.post("/api/bills")
def create_bill(req: Request, d: Invoice):
    key = str(d.key)
    title = clean(d.title)
    if d.cart:
        d.cart.validate_total(d.amount)
    with s.db(True) as c:
        actor = s.user(c, req)
        p = merchant(c, req, "issue")
        if d.mode == "live" and not d.confirm_live:
            s.error("Подтвердите рабочий режим", 403)
        cfg = payments.enabled(c, p).get(d.gateway)
        if not cfg or d.mode != cfg[0]:
            s.error("Провайдер или режим недоступен", 409)
        old = c.execute(
            "SELECT * FROM bills WHERE name=? AND k=?", (p["name"], key)
        ).fetchone()
        if old:
            if (
                old["title"],
                old["amount"],
                old["gateway"],
                old["mode"],
                old["store"],
            ) != (title, d.amount, d.gateway, d.mode, cfg[1]):
                s.error("Этот запрос уже использован", 409)
            if operations.cart(c, old["id"]) != (
                d.cart.model_dump() if d.cart else None
            ):
                s.error("Состав изменился", 409)
            return public_bill(old)
        bid = uuid.uuid4().hex
        c.execute(
            "INSERT INTO bills(id,name,k,amount,title,gateway,mode,store,status,created) VALUES(?,?,?,?,?,?,?,?,?,?)",
            (
                bid,
                p["name"],
                key,
                d.amount,
                title,
                d.gateway,
                d.mode,
                cfg[1],
                "pending" if d.gateway == "demo" else "unknown",
                s.now(),
            ),
        )
        row = owned(c, p, bid)
        if d.cart:
            c.execute(
                "INSERT INTO itemization VALUES(?,?)", (bid, d.cart.model_dump_json())
            )
        settlement.register(c, row, actor)
        if d.gateway == "demo":
            return public_bill(row)
        checkout_cfg = connectors.return_config(c, bid, cfg)
    try:
        remote, url = payments.checkout(row, checkout_cfg)
    except settlement.ERRORS:
        with s.db(True) as c:
            settlement.log(c, row, "checkout.unknown", actor)
            settlement.flag(c, bid, "timeout", "Создание не подтверждено")
        s.error(
            "Создание не подтверждено. Сверьте номер заказа с кабинетом продавца. Повтора не было.",
            502,
        )
    with s.db(True) as c:
        if c.execute(
            "SELECT 1 FROM bills WHERE gateway=? AND store=? AND remote=? AND id!=?",
            (row["gateway"], row["store"], remote, bid),
        ).fetchone():
            settlement.flag(c, bid, "identity", "ID уже связан")
        elif c.execute(
            "UPDATE bills SET remote=?,url=?,status='pending' WHERE id=? AND remote IS NULL",
            (remote, url, bid),
        ).rowcount:
            c.execute("UPDATE checks SET due=? WHERE bill=?", (s.now() + 20, bid))
            settlement.log(c, row, "checkout.pending", actor)
    with s.db() as c:
        return public_bill(owned(c, merchant(c, req, "issue"), bid))


class Mark(Input):
    result: Literal["paid", "cancelled"]


@app.post("/api/bills/{bid}/simulate")
def simulate(req: Request, bid: str, d: Mark):
    with s.db(True) as c:
        p = merchant(c, req, "check")
        row = owned(c, p, bid)
        if row["gateway"] != "demo" or row["status"] != "pending":
            s.error("Недоступно для этого счёта", 409)
        settlement.mark(c, row, d.result, s.user(c, req))
        return public_bill(owned(c, p, bid))


class Check(Input):
    remote: str = Field(default="", max_length=64)


@app.post("/api/bills/{bid}/check")
def check_bill(req: Request, bid: str, d: Check):
    settlement.verify(bid, req, d.remote)
    with s.db() as c:
        owner = merchant(c, req, "check")
        row = owned(c, owner, bid)
        result = public_bill(row)
        if "issue" not in ctl.shop(c, s.user(c, req), req=req)[1] or payments.enabled(
            c, owner
        ).get(row["gateway"], ())[:2] != (row["mode"], row["store"]):
            result["url"] = None
        return result


@app.get("/return")
def landing():
    from fastapi.responses import HTMLResponse

    return HTMLResponse(
        '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mango Bank</title><script defer src="/static/return.js"></script><link rel="stylesheet" href="/static/app.css"><main class="panel"><h1>Возврат со страницы оплаты</h1><p>Итоговый статус проверьте у продавца или в приложении своего банка. Не повторяйте оплату до подтверждения.</p><a href="/">Открыть Mango Bank</a></main></html>'
    )


@app.get("/api/bills/{bid}")
def one_bill(req: Request, bid: str):
    with s.db() as c:
        p, caps = ctl.shop(c, s.user(c, req), "read", req=req)
        row = owned(c, p, bid)
        if "issue" not in caps or payments.enabled(c, p).get(row["gateway"], ())[
            :2
        ] != (row["mode"], row["store"]):
            row["url"] = None
        return dict(
            **public_bill(row),
            **operations.details(c, p, bid, caps),
            checked=c.execute(
                "SELECT checked FROM sales WHERE id=?", (bid,)
            ).fetchone()[0],
            timeline=rows(
                c,
                "SELECT at,event FROM audit WHERE ref=? AND (event LIKE 'status.%' OR event LIKE 'checkout.%' OR event LIKE 'check.%' OR event='bill.created') ORDER BY id",
                bid,
            ),
            ticket=next(
                (
                    r[0]
                    for r in c.execute(
                        "SELECT id FROM tickets WHERE client=? AND bill=? AND closed IS NULL",
                        (s.user(c, req), bid),
                    )
                ),
                None,
            ),
        )


@app.get("/sw.js")
def service_worker():
    return FileResponse(BASE / "public" / "sw.js", media_type="text/javascript")
