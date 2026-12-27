"""Invite-only household journals. A new invite always has its own opaque id."""

import datetime as dt
import uuid
from typing import Literal

from fastapi import APIRouter, Query, Request
from pydantic import Field

import store as s
from controls import Input, event, require_fresh, rows

router = APIRouter(prefix="/api/families")
INVITE_LIFETIME = 7 * 86400


def new_id():
    return uuid.uuid4().hex


def access(c, name, fid, *, owner_only=False):
    row = c.execute(
        """SELECT f.* FROM families f WHERE f.id=? AND
      (owner=? OR (?=0 AND EXISTS(
        SELECT 1 FROM family_access a WHERE a.family=f.id AND a.member=? AND a.accepted IS NOT NULL)))""",
        (fid, name, owner_only, name),
    ).fetchone()
    if not row:
        s.error("Семейный журнал недоступен", 404)
    return row


class NewFamily(Input):
    title: str = Field(min_length=1, max_length=48, pattern=r"^[^\x00-\x1f]+$")


@router.get("")
def overview(req: Request):
    with s.db() as c:
        n = s.user(c, req)
        return dict(
            journals=rows(
                c,
                """SELECT f.id,f.owner,f.title FROM families f
             LEFT JOIN family_access a ON a.family=f.id AND a.member=?
             WHERE f.owner=? OR a.accepted IS NOT NULL ORDER BY f.created""",
                n,
                n,
            ),
            invites=rows(
                c,
                """SELECT a.id,f.title,f.owner,a.expires FROM family_access a
             JOIN families f ON f.id=a.family WHERE a.member=? AND a.accepted IS NULL
             AND a.expires>? ORDER BY a.expires""",
                n,
                s.now(),
            ),
        )


@router.post("")
def create(req: Request, d: NewFamily):
    with s.db(True) as c:
        n = s.user(c, req)
        fid = new_id()
        if not c.execute(
            "INSERT INTO families VALUES(?,?,?,?) ON CONFLICT(owner) DO NOTHING",
            (fid, n, d.title, s.now()),
        ).rowcount:
            s.error("У вас уже есть свой семейный журнал", 409)
        event(c, n, "family.create", fid)
        return dict(id=fid)


@router.get("/{fid}")
def journal(req: Request, fid: str, page: int = Query(0, ge=0, le=1000000)):
    with s.db() as c:
        n = s.user(c, req)
        f = access(c, n, fid)
        entries = rows(
            c,
            """SELECT id,author,day,title,category,amount FROM family_entries
          WHERE family=? ORDER BY day DESC,id DESC LIMIT 51 OFFSET ?""",
            fid,
            page * 50,
        )
        total = c.execute(
            "SELECT coalesce(sum(amount),0) FROM family_entries WHERE family=?", (fid,)
        ).fetchone()[0]
        members = (
            rows(
                c,
                """SELECT id,member,accepted,expires FROM family_access
          WHERE family=? AND (accepted IS NOT NULL OR expires>?) ORDER BY member""",
                fid,
                s.now(),
            )
            if n == f["owner"]
            else []
        )
        return dict(
            id=fid,
            title=f["title"],
            owner=f["owner"],
            members=members,
            balance=total,
            entries=entries[:50],
            more=len(entries) > 50,
        )


class Invite(Input):
    login: str = Field(pattern="^[a-z][a-z0-9_.-]{1,39}$")


@router.post("/{fid}/invite")
def invite(req: Request, fid: str, d: Invite):
    with s.db(True) as c:
        n = s.user(c, req)
        access(c, n, fid, owner_only=True)
        require_fresh(c, req)
        if (
            n == d.login
            or not c.execute(
                """SELECT 1 FROM profiles a JOIN profiles b ON a.example=b.example
            WHERE a.name=? AND b.name=?""",
                (n, d.login),
            ).fetchone()
        ):
            s.error("Укажите другой логин из вашего контура")
        iid = new_id()
        now = s.now()
        if not c.execute(
            """INSERT INTO family_access VALUES(?,?,?,?,NULL)
            ON CONFLICT(family,member) DO UPDATE SET id=excluded.id,expires=excluded.expires
            WHERE family_access.accepted IS NULL AND family_access.expires<=?""",
            (iid, fid, d.login, now + INVITE_LIFETIME, now),
        ).rowcount:
            s.error("Пользователь уже приглашён или участвует в журнале", 409)
        event(c, n, "family.invite", fid)
        return dict(id=iid)


class Answer(Input):
    action: Literal["accept", "decline"]


@router.post("/invitations/{iid}")
def answer(req: Request, iid: str, d: Answer):
    with s.db(True) as c:
        n = s.user(c, req)
        now = s.now()
        query = (
            "UPDATE family_access SET accepted=?"
            if d.action == "accept"
            else "DELETE FROM family_access"
        )
        args = (now,) if d.action == "accept" else ()
        row = c.execute(
            query
            + " WHERE id=? AND member=? AND accepted IS NULL AND expires>? RETURNING family",
            (*args, iid, n, now),
        ).fetchone()
        if not row:
            s.error("Приглашение недоступно или истекло", 404)
        event(c, n, "family." + d.action, row["family"])
        return dict(id=row["family"])


@router.post("/{fid}/remove/{iid}")
def remove(req: Request, fid: str, iid: str):
    with s.db(True) as c:
        n = s.user(c, req)
        access(c, n, fid, owner_only=True)
        if not c.execute(
            "DELETE FROM family_access WHERE id=? AND family=?", (iid, fid)
        ).rowcount:
            s.error("Участник не найден", 404)
        event(c, n, "family.revoke", fid)
        return {"ok": True}


@router.post("/{fid}/leave")
def leave(req: Request, fid: str):
    with s.db(True) as c:
        n = s.user(c, req)
        if not c.execute(
            "DELETE FROM family_access WHERE family=? AND member=? AND accepted IS NOT NULL",
            (fid, n),
        ).rowcount:
            s.error("Участие не найдено", 404)
        event(c, n, "family.leave", fid)
        return {"ok": True}


class SharedEntry(Input):
    key: uuid.UUID
    day: dt.date
    title: str = Field(min_length=1, max_length=80, pattern=r"^[^\x00-\x1f]+$")
    category: str = Field(min_length=1, max_length=32, pattern=r"^[^\x00-\x1f]+$")
    amount: int = Field(strict=True, ge=-1000000000, le=1000000000)


@router.post("/{fid}/entries")
def add(req: Request, fid: str, d: SharedEntry):
    with s.db(True) as c:
        n = s.user(c, req)
        access(c, n, fid)
        if d.amount == 0:
            s.error("Укажите ненулевую сумму")
        args = (fid, n, str(d.key))
        fields = (d.day.isoformat(), d.title, d.category, d.amount)
        old = c.execute(
            "SELECT id,day,title,category,amount FROM family_entries WHERE family=? AND author=? AND k=?",
            args,
        ).fetchone()
        if old:
            if old[1:] != fields:
                s.error("Условия изменены", 409)
            return dict(id=old[0])
        rid = c.execute(
            "INSERT INTO family_entries(family,author,k,day,title,category,amount) VALUES(?,?,?,?,?,?,?)",
            args + fields,
        ).lastrowid
        return dict(id=rid)


@router.post("/{fid}/entries/{eid}/delete")
def delete(req: Request, fid: str, eid: int):
    with s.db(True) as c:
        n = s.user(c, req)
        access(c, n, fid)
        if not c.execute(
            "DELETE FROM family_entries WHERE family=? AND author=? AND id=?",
            (fid, n, eid),
        ).rowcount:
            s.error("Своя запись не найдена", 404)
        return {"ok": True}
