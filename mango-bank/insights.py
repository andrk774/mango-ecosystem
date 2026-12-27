"""Deterministic, local suggestions for a single owner's personal journal."""

import calendar
import datetime as dt
import json
import re
from collections import defaultdict
from itertools import groupby

from fastapi import APIRouter, Request
from pydantic import Field

import store as s
from controls import Input, event, rows

router = APIRouter()


def normalize(value):
    return " ".join(value.casefold().replace("ё", "е").split())


def month_day(index, anchor):
    year, month = divmod(index, 12)
    return dt.date(
        year, month + 1, min(anchor, calendar.monthrange(year, month + 1)[1])
    )


def month_index(day):
    return day.year * 12 + day.month - 1


def monthly_patterns(c, n, today):
    # A missing month, a duplicate within a month, or a one-off spike is ambiguous.
    current = month_index(today)
    start = month_day(current - 3, 1)
    history = defaultdict(list)
    for r in rows(
        c,
        """SELECT id,day,title,category,-amount amount FROM entries
       WHERE name=? AND amount<0 AND day BETWEEN ? AND ? ORDER BY day,id""",
        n,
        start.isoformat(),
        today.isoformat(),
    ):
        history[normalize(r["title"]), normalize(r["category"])].append(r)
    active = {
        normalize(r[0])
        for r in c.execute(
            "SELECT title FROM plans WHERE owner=? AND kind='subscription'", (n,)
        )
    }
    reviewed = {
        r[0]
        for r in c.execute(
            "SELECT fingerprint FROM subscription_choices WHERE owner=?", (n,)
        )
    }
    result = []
    for (title, _), entries in history.items():
        if title in active or len(entries) < 3:
            continue
        months = [list(group) for _, group in groupby(entries, lambda r: r["day"][:7])][
            -3:
        ]
        if len(months) < 3 or any(len(group) != 1 for group in months):
            continue
        charges = [group[0] for group in months]
        days = [dt.date.fromisoformat(r["day"]) for r in charges]
        if any(month_index(b) - month_index(a) != 1 for a, b in zip(days, days[1:])):
            continue
        prices = [r["amount"] for r in charges]
        if max(prices) * 100 > min(prices) * 105:
            continue
        # Keep a 31st-of-month anchor across February and shorter months.
        anchor = max(d.day for d in days)
        if any(abs((month_day(month_index(d), anchor) - d).days) > 3 for d in days):
            continue
        due = month_day(month_index(days[-1]) + 1, anchor)
        if due < today:
            due = month_day(current + 1, anchor)
        if due > dt.date(2100, 12, 31):
            continue
        # Bind confirmation to the displayed date, but remember the decision
        # for these specific charges even if the next date rolls forward.
        fingerprint = s.digest(json.dumps([n, charges], sort_keys=True))
        if fingerprint not in reviewed:
            result.append(
                dict(
                    id=s.digest(fingerprint + due.isoformat()),
                    fingerprint=fingerprint,
                    title=charges[-1]["title"],
                    category=charges[-1]["category"],
                    amount=prices[-1],
                    day=due.isoformat(),
                    anchor=anchor,
                    evidence=[dict(day=r["day"], amount=r["amount"]) for r in charges],
                )
            )
    return result


class Choice(Input):
    accept: bool = Field(strict=True)


@router.get("/api/subscriptions/suggestions")
def suggestions(req: Request):
    from personal import today

    with s.db() as c:
        options = monthly_patterns(c, s.user(c, req), today())
        for option in options:
            del option["fingerprint"]
        return options


@router.post("/api/subscriptions/suggestions/{fingerprint}")
def decide(req: Request, fingerprint: str, d: Choice):
    from personal import today

    with s.db(True) as c:
        n = s.user(c, req)
        match = next(
            (r for r in monthly_patterns(c, n, today()) if r["id"] == fingerprint), None
        )
        if not match:
            s.error("Подсказка устарела. Обновите календарь", 409)
        c.execute(
            "INSERT INTO subscription_choices VALUES(?,?,?,?)",
            (n, match["fingerprint"], int(d.accept), s.now()),
        )
        if not d.accept:
            return dict(accepted=False)
        pid = c.execute(
            """INSERT INTO plans(owner,kind,title,amount,day,anchor)
            VALUES(?,'subscription',?,?,?,?)""",
            (n, match["title"], match["amount"], match["day"], match["anchor"]),
        ).lastrowid
        event(c, n, "subscription.confirmed", pid)
        return dict(accepted=True, id=pid)


PERIOD = re.compile(
    r"(?:(?P<term>.+?) )??(?:за )?(?P<span>прошлую неделю|эту неделю|последние 7 дней|прошлый месяц|этот месяц|вчера|сегодня)"
)


def period_dates(span, today):
    monday = today - dt.timedelta(days=today.weekday())
    first = today.replace(day=1)
    yesterday = today - dt.timedelta(days=1)
    prev_end = first - dt.timedelta(days=1)
    return {
        "прошлую неделю": (
            monday - dt.timedelta(days=7),
            monday - dt.timedelta(days=1),
        ),
        "эту неделю": (monday, today),
        "последние 7 дней": (today - dt.timedelta(days=6), today),
        "прошлый месяц": (prev_end.replace(day=1), prev_end),
        "этот месяц": (first, today),
        "вчера": (yesterday, yesterday),
        "сегодня": (today, today),
    }[span]


def parse_search(c, n, q, today):
    """Resolve a time phrase once. Never send the query to a third party."""
    match = PERIOD.fullmatch(" ".join(q.casefold().split()).rstrip(".?!"))
    if not match:
        return None
    start, end = period_dates(match["span"], today)
    term = match["term"] or ""
    categories = {
        normalize(x): x
        for x in (
            "Кафе",
            "Транспорт",
            "Продукты",
            "Подписки",
            "Переводы",
            "Пополнение",
            "Покупки",
            "Дом",
            "Зарплата",
        )
    }
    if term:
        for (category,) in c.execute(
            """SELECT DISTINCT category FROM entries WHERE name=?
            UNION SELECT DISTINCT category FROM ledger WHERE name=?""",
            (n, n),
        ):
            categories[normalize(category)] = category
    category = categories.get(normalize(term), "")
    return dict(q="" if category else term, category=category, start=start, end=end)
