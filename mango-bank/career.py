from typing import Literal
from fastapi import APIRouter, Request
from pydantic import Field
from controls import Input, rows, has, require, event, track
import store as s

router = APIRouter()

LESSONS = {
    "budget": (
        "Учебный бюджет",
        "План 5 000 ₽. Вы потратили 1 200 ₽ и 800 ₽. Сколько осталось?",
        ["3 000 ₽", "2 000 ₽"],
        0,
    ),
    "csv": (
        "Первая выписка",
        "В предпросмотре строка 3 содержит сумму 5,7,2. Как поступить?",
        ["Импортировать как есть", "Исправить сумму и повторить проверку"],
        1,
    ),
    "payment": (
        "Учебный магазин",
        "Провайдер не ответил, покупатель закрыл вкладку. Что делать?",
        ["Создать ещё один платёж", "Проверить исходный заказ у провайдера"],
        1,
    ),
    "handover": (
        "Передача обращения",
        "Оператор уходит в отпуск. Как передать вопрос?",
        ["Сохранить историю и срок", "Создать новое обращение"],
        0,
    ),
}


def overview(c, n):
    return dict(
        jobs=rows(
            c,
            """SELECT j.*,a.status FROM jobs j LEFT JOIN applications a ON a.job=j.id AND a.applicant=?
        WHERE active=1 OR a.status IS NOT NULL OR (j.hr=? AND ?) ORDER BY role,team,city""",
            n,
            n,
            has(c, n, "hr"),
        ),
        applications=(
            rows(
                c,
                "SELECT a.*,j.role,j.city FROM applications a JOIN jobs j ON a.job=j.id WHERE j.hr=? AND a.status!='withdrawn' ORDER BY updated",
                n,
            )
            if has(c, n, "hr")
            else []
        ),
        lessons=[
            dict(id=k, title=v[0], question=v[1], answers=v[2])
            for k, v in LESSONS.items()
        ],
        done=[x[0] for x in c.execute("SELECT lesson FROM lessons WHERE name=?", (n,))],
    )


class Job(Input):
    role: str = Field(min_length=2, max_length=70)
    team: str = Field(min_length=2, max_length=64)
    city: str = Field(min_length=2, max_length=64)
    experience: Literal["Без опыта", "1–3 года", "3–6 лет", "Более 6 лет"]
    format: Literal["Офис", "Гибрид", "Удалённо"]
    intern: bool = Field(strict=True)


@router.post("/api/jobs")
def post_job(req: Request, d: Job):
    with s.db(True) as c:
        n = s.user(c, req)
        require(c, n, "hr")
        cur = c.execute(
            "INSERT INTO jobs(role,team,city,experience,format,intern,hr) VALUES(?,?,?,?,?,?,?)",
            (*d.model_dump().values(), n),
        )
        return dict(id=cur.lastrowid)


class Application(Input):
    action: Literal["apply", "withdraw", "archive", "invite", "reject"]
    applicant: str = ""


@router.post("/api/jobs/{jid}")
def application(req: Request, jid: int, d: Application):
    with s.db(True) as c:
        n = s.user(c, req)
        j = c.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
        if not j:
            s.error("Нет вакансии", 404)
        if d.action == "apply":
            if not j["active"]:
                s.error("Приём завершён", 409)
            c.execute(
                "INSERT OR IGNORE INTO applications VALUES(?,?,'sent',?)",
                (jid, n, s.now()),
            )
        elif d.action == "withdraw":
            c.execute(
                "UPDATE applications SET status='withdrawn',updated=? WHERE job=? AND applicant=?",
                (s.now(), jid, n),
            )
        else:
            require(c, n, "hr")
            if j["hr"] != n:
                s.error("Чужая вакансия", 403)
            if d.action == "archive":
                c.execute("UPDATE jobs SET active=0 WHERE id=?", (jid,))
            elif not c.execute(
                "UPDATE applications SET status=?,updated=? WHERE job=? AND applicant=? AND status='sent'",
                (d.action, s.now(), jid, d.applicant),
            ).rowcount:
                s.error("Нет нового отклика", 409)
        event(c, n, "job." + d.action, jid)
    return {"ok": True}


class Lesson(Input):
    id: str
    answer: int = Field(ge=0, le=1)


@router.post("/api/lesson")
def practice(req: Request, d: Lesson):
    with s.db(True) as c:
        n = s.user(c, req)
        if d.id not in LESSONS:
            s.error("Нет урока", 404)
        ok = LESSONS[d.id][3] == d.answer
        if ok:
            c.execute("INSERT OR IGNORE INTO lessons VALUES(?,?)", (n, d.id))
            track(c, n, "lesson." + d.id)
        return dict(ok=ok)
