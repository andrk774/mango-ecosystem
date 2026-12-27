"""Private shortcuts. A saved draft has no authority to move money."""

import re
from typing import Annotated, Literal

from fastapi import APIRouter, Path, Request
from pydantic import Field, model_validator

import store as s
from controls import Input, rows

router = APIRouter(prefix="/api/payment-prefs")
PROVIDER = r"^[a-z][a-z0-9-]{1,39}$"
LOGIN = r"^[a-z][a-z0-9_.-]{1,39}$"
LIMIT = 100


class Favorite(Input):
    target: str = Field(pattern=PROVIDER)
    saved: bool = Field(strict=True)


class Template(Input):
    label: str = Field(min_length=1, max_length=48, pattern=r"^[^\x00-\x1f\x7f]+$")
    kind: Literal["transfer", "service"]
    target: str = Field(max_length=40)
    amount: int = Field(strict=True, gt=0, le=100000000)
    note: str = Field(default="", max_length=80, pattern=r"^[^\x00-\x1f\x7f]*$")

    @model_validator(mode="after")
    def validate_target(self):
        pattern = LOGIN if self.kind == "transfer" else PROVIDER
        if not re.fullmatch(pattern, self.target):
            raise ValueError("Проверьте получателя или поставщика")
        return self


def owner(c, req):
    # Shop permissions never convey access to another person's shortcuts.
    name = s.user(c, req)
    if req.headers.get("X-Mango-User", name) != name:
        s.error("Аккаунт изменился. Обновите страницу", 409)
    return name


def preferences(c, name):
    return dict(
        favorites=[
            r[0]
            for r in c.execute(
                "SELECT target FROM payment_favorites WHERE owner=? ORDER BY id DESC",
                (name,),
            )
        ],
        templates=rows(
            c,
            """SELECT id,label,kind,target,amount,note FROM payment_templates
               WHERE owner=? ORDER BY id DESC""",
            name,
        ),
    )


@router.get("")
def get_preferences(req: Request):
    with s.db() as c:
        return preferences(c, owner(c, req))


@router.post("/favorite")
def favorite(req: Request, d: Favorite):
    with s.db(True) as c:
        name = owner(c, req)
        if d.saved:
            c.execute(
                """INSERT INTO payment_favorites(owner,target) VALUES(?,?)
                   ON CONFLICT(owner,target) DO NOTHING""",
                (name, d.target),
            )
        else:
            c.execute(
                "DELETE FROM payment_favorites WHERE owner=? AND target=?",
                (name, d.target),
            )
        result = preferences(c, name)
        if len(result["favorites"]) > LIMIT:
            s.error(f"В избранном может быть до {LIMIT} поставщиков", 409)
        return result


@router.post("/templates")
def save_template(req: Request, d: Template):
    with s.db(True) as c:
        name = owner(c, req)
        if d.kind == "transfer":
            if d.target == name:
                s.error("Выберите другого получателя")
            if not c.execute(
                """SELECT 1 FROM profiles a JOIN profiles b ON a.example=b.example
                   WHERE a.name=? AND b.name=?""",
                (name, d.target),
            ).fetchone():
                s.error("Получатель не найден", 404)
        label = " ".join(d.label.split())
        terms = (d.kind, d.target, d.amount, d.note)
        prior = c.execute(
            """SELECT kind,target,amount,note FROM payment_templates
               WHERE owner=? AND label_key=?""",
            (name, label.casefold()),
        ).fetchone()
        if prior:
            if tuple(prior) != terms:
                s.error("Шаблон с таким названием уже есть", 409)
        elif not c.execute(
            """INSERT INTO payment_templates(owner,label,label_key,kind,target,amount,note)
               VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,kind,target,amount,note) DO NOTHING""",
            (name, label, label.casefold(), *terms),
        ).rowcount:
            s.error("Шаблон с такими данными уже есть", 409)
        result = preferences(c, name)
        if len(result["templates"]) > LIMIT:
            s.error(f"Можно сохранить до {LIMIT} шаблонов", 409)
        return result


@router.post("/templates/{tid}/delete")
def delete_template(req: Request, tid: Annotated[int, Path(gt=0, lt=2**63)], d: Input):
    with s.db(True) as c:
        name = owner(c, req)
        if not c.execute(
            "DELETE FROM payment_templates WHERE owner=? AND id=?", (name, tid)
        ).rowcount:
            s.error("Шаблон не найден", 404)
        return preferences(c, name)
