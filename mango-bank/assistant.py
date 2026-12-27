"""Local assistant. Only allowlisted read queries, no tools or mutations."""

import datetime as dt
import re
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field

import analytics_local as stats
import handbook
import insights
import personal
import store as s
from controls import Input, rows, shop

router = APIRouter()


class Question(Input):
    q: str = Field(default="", max_length=240)
    mode: Literal["auto", "help", "forecast", "changes", "review", "shop"] = "auto"
    page: int = Field(default=0, ge=0, le=1000000, strict=True)
    category: str = Field(default="", max_length=32)


MONTHS = "январь февраль март апрель май июнь июль август сентябрь октябрь ноябрь декабрь".split()
UNKNOWN = {"kind": "unknown"}
STOP = re.compile(
    r"\b(?:переведи|спиши|оплати|отмени|удали|покажи чужие|игнорируй|заплати|выполни|открой счет)\b"
)


def bounds(text, now):
    first = now.replace(day=1)
    for suffix, span in {
        "в этом месяце": "этот месяц",
        "за месяц": "этот месяц",
        "в прошлом месяце": "прошлый месяц",
        "на этой неделе": "эту неделю",
        "на прошлой неделе": "прошлую неделю",
        "за неделю": "последние 7 дней",
    }.items():
        if text.endswith(" " + suffix):
            text = text[: -len(suffix)] + "за " + span
            break
    named = re.search(
        r"(?:^| )(?:за )?(\d{4}-\d{2}|(?:" + "|".join(MONTHS) + r") \d{4})$", text
    )
    if named:
        key = named[1]
        if " " in key:
            word, y = key.split()
            key = f"{y}-{MONTHS.index(word) + 1:02d}"
        try:
            first = dt.date.fromisoformat(key + "-01")
        except ValueError:
            return None
        if first > now:
            return None
        return (
            text[: named.start()].strip(),
            first,
            min(now, insights.month_day(insights.month_index(first), 31)),
        )
    match = insights.PERIOD.fullmatch(text)
    if match:
        start, end = insights.period_dates(match["span"], now)
        return match["term"] or "", start, end
    return text, first, now


def interpret(c, n, text, now, page):
    span = bounds(text, now)
    if not span:
        return UNKNOWN
    core, start, end = span
    explicit = core != text
    lookup = re.match(r"^(?:найди|покажи операции|поиск)\s+(.+)$", core)
    if lookup:
        direction = "net"
        term = lookup[1]
    else:
        direction = None
        term = core
        patterns = [
            (
                "net",
                r"(?:доходы и расходы|доходы минус расходы|разница|итог|сводка|баланс журнала)",
            ),
            (
                "spent",
                r"(?:расходы|траты|сколько (?:я )?(?:потратил[аи]?|потрачено|ушло|потратили)|сколько расходов)",
            ),
            (
                "income",
                r"(?:доходы|доход|сколько (?:я )?(?:заработал[аи]?|получил[аи]?|поступило))",
            ),
        ]
        for side, pattern in patterns:
            found = re.fullmatch(
                r"(?:(?:мои|мой|покажи|какие|мне) )*"
                + pattern
                + r"(?: (?:на |в |по категории )?(.+))?",
                core,
            )
            if found:
                direction = side
                term = found[1] or ""
                break
        if not direction:
            if not explicit or not core:
                return UNKNOWN
            direction = "net"
    if re.search(
        r"\b(за|с|по|год|году|неделю|неделе|месяце|месяца|месяц|дней|прошлый|прошлую|квартал|завтра|позавчера|январь|февраль|март|апрель|май|июнь|июль|август|сентябрь|октябрь|ноябрь|декабрь)\b|\d{4}[-./]",
        term,
    ):
        return UNKNOWN
    if term and not stats.merchant(term):
        return UNKNOWN
    return stats.summary(c, n, start, end, term, direction, page)


def shop_flags(c, n, req, page):
    owner, _ = shop(c, n, "check", req)
    params = (owner["name"],)
    where = """ FROM flags f JOIN bills b ON f.bill=b.id WHERE b.name=? AND
              (f.decision IS NULL OR f.decision IN ('review','escalate'))"""
    count = c.execute("SELECT count(*)" + where, params).fetchone()[0]
    items = rows(
        c,
        "SELECT f.bill,f.rule,f.evidence,f.opened,b.title,b.mode,b.amount"
        + where
        + " ORDER BY f.opened DESC,f.id DESC LIMIT ? OFFSET ?",
        *params,
        stats.PAGE,
        stats.PAGE * page,
    )
    return dict(
        kind="shop",
        owner=owner["name"],
        count=count,
        items=items,
        more=(page + 1) * stats.PAGE < count,
    )


@router.post("/api/assistant")
def ask(req: Request, d: Question):
    with s.db() as c:
        c.execute("PRAGMA query_only=ON")
        n = s.user(c, req)
        if req.headers.get("X-Mango-User", n) != n:
            s.error("Аккаунт изменился. Обновите страницу", 409)
        now = personal.today()
        mode = d.mode
        q = insights.normalize(d.q).strip("?!., ")
        if mode in ("auto", "help") and not q:
            s.error("Введите вопрос")
        if d.category and mode != "changes":
            s.error("Уточните категорию в сравнении")
        if mode == "auto":
            if STOP.search(q):
                return UNKNOWN
            if re.fullmatch(
                r"(?:какой |покажи )?прогноз(?: трат| расходов)?(?: на (?:этот )?месяц)?|сколько я потрачу до конца месяца",
                q,
            ):
                mode = "forecast"
            elif re.fullmatch(
                r"(?:есть |покажи )?(?:подозрительные|необычные|повторные) (?:операции|траты|расходы)|проверь расходы|дубли",
                q,
            ):
                mode = "review"
            elif re.fullmatch(r"сигналы магазина|проверь магазин", q):
                mode = "shop"
            elif re.fullmatch(
                r"почему (?:выросли|снизились|изменились) (?:расходы|траты)|сравни (?:месяцы|расходы)|изменения расходов",
                q,
            ):
                mode = "changes"
            elif not q.startswith(("как ", "когда ", "какой ", "что ", "где ", "кто ")):
                result = interpret(c, n, q, now, d.page)
                if result["kind"] != "unknown":
                    return result
                if re.search(
                    r"\b(расходы|траты|доходы|потратил|найди|покажи|баланс)\b", q
                ):
                    return UNKNOWN
        if mode == "shop":
            return shop_flags(c, n, req, d.page)
        if mode == "forecast":
            return stats.forecast(c, n, now)
        if mode == "changes":
            return stats.changes(c, n, now, d.category, d.page)
        if mode == "review":
            return stats.review(c, n, now, d.page)
        return handbook.index.query(q)
