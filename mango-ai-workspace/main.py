from pathlib import Path
from contextlib import asynccontextmanager
import json
import asyncio
import logging
import manage
import os
from urllib.parse import urlsplit
from typing import Literal
from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, ConfigDict
from starlette.concurrency import run_in_threadpool
import store as s
import files
import assist
import identity

BASE = Path(__file__).parent


async def snapshots():
    while True:
        await asyncio.sleep(600)
        try:
            await run_in_threadpool(manage.auto_backup)
        except Exception:
            logging.error(
                "Ошибка резервного копирования. Проверьте свободное место и каталог backups."
            )


@asynccontextmanager
async def lifespan(app):
    s.setup()
    task = asyncio.create_task(snapshots())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(identity.router)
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
            or headers.get("x-mango") != "1"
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
    return JSONResponse(
        {"detail": str(exc) if type(exc) is ValueError else "Некорректные данные"}, 400
    )


@app.exception_handler(RequestValidationError)
async def invalid(req, exc):
    return JSONResponse({"detail": "Проверьте длину и формат полей"}, 422)


@app.get("/")
def index():
    return FileResponse(BASE / "index.html")


@app.get("/sw.js")
def sw():
    return FileResponse(BASE / "public/sw.js", media_type="application/javascript")


@app.get("/health")
def health():
    with s.db() as c:
        c.execute("SELECT 1 FROM projects LIMIT 1")
    return dict(status="ok", version="0.1.0")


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


@app.get("/api/me")
def me(req: Request):
    with s.db() as c:
        name = s.user(c, req)
        projects = rows(
            c,
            """SELECT p.*,CASE WHEN p.owner=? THEN 'owner' ELSE m.role END role FROM projects p LEFT JOIN members m ON p.id=m.project AND m.name=? WHERE p.owner=? OR m.name IS NOT NULL ORDER BY updated DESC,p.rowid DESC""",
            name,
            name,
            name,
        )
        providers, online = assist.providers(c, name)
        return dict(
            cloudLimit=int(os.getenv("DAILY_CLOUD_TASKS", "10")),
            user=name,
            projects=projects,
            providers=providers,
            online=online,
            names=assist.NAMES,
            plugins=assist.PLUGINS,
            limit=int(os.getenv("DAILY_TASKS", "100")),
        )


class New(Input):
    title: str = Field(min_length=1, max_length=64)
    template: Literal["python", "blank"] = "python"


class Github(New):
    repo: str = Field(max_length=150)
    branch: str = Field(default="main", max_length=65)


@app.post("/api/projects")
def new(req: Request, d: New):
    with s.db(True) as c:
        return s.create(
            c,
            s.user(c, req),
            d.title,
            files.SAMPLE
            if d.template == "python"
            else {"README.md": "# " + d.title + "\n"},
            "template",
        )


@app.post("/api/import")
async def upload(req: Request, title: str):
    with s.db() as c:
        s.user(c, req)
    if len(title) > 64:
        s.error("Слишком длинное название")
    data = await run_in_threadpool(files.unpack, await req.body())
    with s.db(True) as c:
        return s.create(c, s.user(c, req), title, data, "zip")


@app.post("/api/github")
def github(req: Request, d: Github):
    with s.db() as c:
        s.user(c, req)
    data = files.github(d.repo, d.branch)
    with s.db(True) as c:
        return s.create(
            c, s.user(c, req), d.title, data, "github:" + d.repo + "@" + d.branch
        )


P = "/api/projects/{pid}"


@app.get(P)
def project(req: Request, pid: str):
    with s.db() as c:
        p = s.role(c, s.user(c, req), pid)
        start = s.now() // 86400 * 86400
        return dict(
            **dict(p),
            files=s.read(c, pid, p["rev"]),
            versions=rows(
                c,
                "SELECT rev,ts,author,note FROM versions WHERE project=? ORDER BY rev DESC",
                pid,
            ),
            members=rows(c, "SELECT name,role FROM members WHERE project=?", pid),
            events=rows(
                c,
                "SELECT ts,author,note FROM events WHERE project=? ORDER BY id DESC LIMIT 60",
                pid,
            ),
            cloudToday=assist.cloud_usage(c, p["owner"], start)
            if p["role"] == "owner"
            else None,
            usage=rows(
                c,
                "SELECT provider,model,count(*) requests,sum(input) input,sum(output) output,sum(cost) cost,count(cost) priced FROM usage WHERE project=? AND ts>=? GROUP BY provider,model",
                pid,
                start,
            ),
            today=c.execute(
                "SELECT count(*) FROM usage WHERE owner=? AND ts>=?",
                (p["owner"], start),
            ).fetchone()[0]
            if p["role"] == "owner"
            else None,
        )


@app.get(P + "/export")
def export(req: Request, pid: str):
    with s.db() as c:
        rev = s.role(c, s.user(c, req), pid)["rev"]
        data = s.read(c, pid, rev)
    return Response(
        files.pack(data),
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="mango-{pid[:8]}-v{rev}.zip"'
        },
    )


@app.get(P + "/versions/{rev}")
def version(req: Request, pid: str, rev: int):
    with s.db() as c:
        s.role(c, s.user(c, req), pid)
        return dict(files=s.read(c, pid, rev))


class Edit(Input):
    rev: int = Field(gt=0, lt=2**31)


class Change(Edit):
    path: str = Field(min_length=1, max_length=240)
    text: str | None = None


@app.put(P + "/files")
def change(req: Request, pid: str, d: Change):
    with s.db(True) as c:
        user = s.user(c, req)
        s.role(c, user, pid, "edit", d.rev)
        data = s.read(c, pid, d.rev)
        files.path(d.path)
        if d.text is None:
            if d.path not in data:
                s.error("Файл не найден", 404)
            del data[d.path]
        elif data.get(d.path) == d.text:
            return dict(rev=d.rev)
        else:
            data[d.path] = d.text
        return dict(
            rev=s.save(
                c,
                pid,
                user,
                d.rev,
                data,
                ("Удалён " if d.text is None else "Сохранён ") + d.path,
            )
        )


class Restore(Edit):
    target: int = Field(gt=0, lt=2**31)


@app.post(P + "/restore")
def restore(req: Request, pid: str, d: Restore):
    with s.db(True) as c:
        user = s.user(c, req)
        s.role(c, user, pid, "owner", d.rev)
        return dict(
            rev=s.save(
                c,
                pid,
                user,
                d.rev,
                s.read(c, pid, d.target),
                f"Возврат к версии {d.target}",
            )
        )


class Delete(Edit):
    title: str


@app.post(P + "/delete")
def delete(req: Request, pid: str, d: Delete):
    with s.db(True) as c:
        p = s.role(c, s.user(c, req), pid, "owner", d.rev)
        if d.title != p["title"]:
            s.error("Название не совпадает")
        c.execute("DELETE FROM projects WHERE id=?", (pid,))
        c.execute("UPDATE usage SET project=NULL WHERE project=?", (pid,))
    return {"ok": True}


class Member(Input):
    name: str = Field(min_length=2, max_length=40)
    role: Literal["read", "edit", "remove"]


@app.post(P + "/members")
def members(req: Request, pid: str, d: Member):
    with s.db(True) as c:
        user = s.user(c, req)
        s.role(c, user, pid, "owner")
        if (
            user == d.name
            or not c.execute("SELECT 1 FROM users WHERE name=?", (d.name,)).fetchone()
        ):
            s.error("Укажите другого зарегистрированного участника")
        c.execute("DELETE FROM members WHERE project=? AND name=?", (pid, d.name))
        if d.role != "remove":
            c.execute("INSERT INTO members VALUES(?,?,?)", (pid, d.name, d.role))
        if d.role != "edit":
            c.execute(
                "UPDATE jobs SET status='cancelled',lease=NULL WHERE project=? AND author=? AND status IN ('running','queued')",
                (pid, d.name),
            )
        s.audit(c, pid, user, f"Доступ · {d.name} · {d.role}")
    return {"ok": True}


class Plugin(Input):
    key: str
    enabled: bool


@app.post(P + "/plugins")
def plugin(req: Request, pid: str, d: Plugin):
    with s.db(True) as c:
        user = s.user(c, req)
        p = s.role(c, user, pid, "owner")
        if d.key not in assist.PLUGINS:
            s.error("Нет расширения")
        keys = set(json.loads(p["tools"]))
        (keys.add if d.enabled else keys.discard)(d.key)
        c.execute(
            "UPDATE projects SET tools=? WHERE id=?", (json.dumps(sorted(keys)), pid)
        )
        s.audit(
            c,
            pid,
            user,
            ("Включено · " if d.enabled else "Выключено · ") + assist.PLUGINS[d.key],
        )
    return {"ok": True}


class Tool(Edit):
    key: str
    path: str


@app.post(P + "/tool")
def tool(req: Request, pid: str, d: Tool):
    with s.db() as c:
        p = s.role(c, s.user(c, req), pid, "read", d.rev)
        data = s.read(c, pid, d.rev)
        if d.key not in json.loads(p["tools"]) or d.path not in data:
            s.error("Недоступно", 403)
    a, b = assist.tool(d.key, d.path, data[d.path])
    return dict(answer=a, proposal=b)


@app.get(P + "/jobs")
def jobs(req: Request, pid: str, known: str = ""):
    with s.db(True) as c:
        s.role(c, s.user(c, req), pid)
        assist.expire(c)
        if known:
            # Only the newest job can be active in a project.
            head = c.execute(
                "SELECT id,status FROM jobs WHERE project=? ORDER BY rowid DESC LIMIT 1",
                (pid,),
            ).fetchone()
            if known == (head["id"] + "." + head["status"] if head else "empty"):
                return None
        return rows(
            c,
            "SELECT id,rev,path,kind,prompt,provider,model,status,answer,author,created FROM jobs WHERE project=? ORDER BY rowid DESC LIMIT 40",
            pid,
        )


@app.post(P + "/jobs/{jid}/cancel")
def cancel(req: Request, pid: str, jid: str):
    with s.db(True) as c:
        user = s.user(c, req)
        p = s.role(c, user, pid, "edit")
        if not c.execute(
            "UPDATE jobs SET status='cancelled',lease=NULL WHERE project=? AND id=? AND (author=? OR ?=1) AND status IN ('queued','running')",
            (pid, jid, user, int(p["role"] == "owner")),
        ).rowcount:
            s.error("Уже завершено или нет доступа", 409)
        s.audit(c, pid, user, "Задание отменено")
    return {"ok": True}


class Task(Edit):
    path: str = Field(max_length=240)
    question: str = Field(min_length=1, max_length=4000)
    provider: str = Field(default="local", max_length=20)
    confirm: bool = False


@app.post(P + "/ask")
def ask(req: Request, pid: str, d: Task):
    with s.db(True) as c:
        user = s.user(c, req)
        p = s.role(c, user, pid, "edit", d.rev)
        providers, online = assist.providers(c, user)
        if d.provider in assist.CLOUD and p["role"] != "owner":
            s.error("Облачные запросы доступны только владельцу", 403)
        if d.provider == "shell":
            if not online:
                s.error("Исполнитель отключён", 503)
            if not d.confirm:
                s.error("Подтвердите запуск команды", 403)
            model = "sandbox"
        else:
            if d.provider not in providers:
                s.error("Провайдер не настроен", 503)
            model = providers[d.provider]
            if d.provider != "local" and not d.confirm:
                s.error("Подтвердите передачу выбранного файла", 403)
        body = s.read(c, pid, d.rev).get(d.path)
        if body is None:
            s.error("Файл отсутствует", 404)
        if d.provider not in ("shell", "local") and len(body) > 30000:
            s.error("Выберите файл до 30 000 символов")
        job = assist.enqueue(
            c,
            p,
            user,
            "shell" if d.provider == "shell" else "chat",
            d.provider,
            d.path,
            d.question,
            model,
        )
    if job["status"] == "queued":
        return {"id": job["id"], "status": "queued"}
    try:
        result = (
            (assist.local(d.path, body, d.question), None, None, 0)
            if d.provider == "local"
            else assist.ollama(model, d.path, body, d.question)
        )
        with s.db(True) as c:
            s.role(c, s.user(c, req), pid, "edit")
            assist.record(c, job, result)
            r = c.execute(
                "SELECT id,status,answer FROM jobs WHERE id=?", (job["id"],)
            ).fetchone()
            if not r:
                s.error("Задача закрыта", 409)
            return dict(r)
    except (OSError, ValueError, TypeError, KeyError, RecursionError):
        with s.db(True) as c:
            c.execute(
                "UPDATE jobs SET status='failed',answer='Модель недоступна или вернула некорректный ответ' WHERE id=? AND status='running'",
                (job["id"],),
            )
        s.error("Не удалось получить ответ модели", 502)


class Compare(Edit):
    path: str | None = None
    text: str | None = None
    target: int | None = Field(default=None, gt=0, lt=2**31)


@app.post(P + "/compare")
def compare(req: Request, pid: str, d: Compare):
    import difflib

    with s.db() as c:
        s.role(c, s.user(c, req), pid, "read", d.rev)
        before = s.read(c, pid, d.rev)
        if d.target is not None:
            after = s.read(c, pid, d.target)
        else:
            if not d.path:
                s.error("Укажите файл")
            after = before.copy()
            if d.text is None:
                after.pop(d.path, None)
            else:
                after[d.path] = d.text
            files.validate(after)
    lines = []
    for k in sorted(set(before) | set(after)):
        if before.get(k) == after.get(k):
            continue
        a = before.get(k, "")
        b = after.get(k, "")
        if len(a) + len(b) > 80000 or a.count("\n") + b.count("\n") > 5000:
            lines.append(
                f"{k} · полный файл доступен в редакторе ({len(a)} → {len(b)} символов)"
            )
            continue
        delta = list(
            difflib.unified_diff(
                a.splitlines(keepends=True),
                b.splitlines(keepends=True),
                "a/" + k,
                "b/" + k,
                n=3,
            )
        )
        lines.extend([line.rstrip("\n") for line in delta] or [k + " · пустой файл"])
        if len(lines) > 800:
            break
    return {
        "diff": "\n".join(lines[:800])[:80000],
        "partial": len(lines) > 800
        or sum(map(len, lines)) > 79000
        or any("полный файл доступен" in line for line in lines),
    }
