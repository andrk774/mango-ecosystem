import calendar
import datetime as dt
import re
from collections import Counter

from fastapi import APIRouter, Query, Request

import store as s
from controls import Input, rows
from personal import today as utc_today

router = APIRouter()


def overlap(c, n, items):
    def key(x):
        return (x["day"], x["amount"], " ".join(x["title"].casefold().split()))

    counts = Counter()
    days = {x["day"] for x in items}
    for d in days:
        counts.update(
            key(x)
            for x in c.execute(
                "SELECT day,amount,title FROM entries WHERE name=? AND day=?", (n, d)
            )
        )
    result = []
    for i, x in enumerate(items):
        if counts[key(x)] > 0:
            counts[key(x)] -= 1
            result.append(i)
    return result


VOCAB = {
    "Транспорт": "такси метро автобус электричка",
    "Кафе": "кафе кофейня ужин обед",
    "Продукты": "супермаркет продукты рынок",
    "Подписки": "кино подписка интернет",
}


def suggest(history, title):
    words = set(re.findall(r"\w+", title.casefold()))
    votes = Counter()
    for x in history:
        tokens = set(re.findall(r"\w+", x["title"].casefold()))
        if words & tokens:
            votes[x["category"]] += len(words & tokens) / len(words | tokens)
    if votes and votes.most_common(1)[0][1] > sum(votes.values()) * 0.65:
        return {"category": votes.most_common(1)[0][0], "basis": "По вашим операциям"}
    found = [cat for cat, keys in VOCAB.items() if words & set(keys.split())]
    if len(found) == 1:
        return {"category": found[0], "basis": "По словарю"}
    return {"category": "", "basis": "Недостаточно данных"}


class Hint(Input):
    title: str


@router.post("/api/hint")
def hint(req: Request, d: Hint):
    with s.db() as c:
        n = s.user(c, req)
        return suggest(
            c.execute(
                "SELECT title,category FROM entries WHERE name=? AND amount<0 ORDER BY id DESC LIMIT 500",
                (n,),
            ),
            d.title[:80],
        )


@router.get("/api/report")
def report(
    req: Request, month: str, category: str = "", page: int = Query(0, ge=0, le=1000000)
):
    try:
        day = dt.date.fromisoformat(month + "-01")
    except ValueError:
        s.error("Неверный месяц")
    if day.isoformat()[:7] != month:
        s.error("Неверный месяц")
    today = utc_today()
    days = calendar.monthrange(day.year, day.month)[1]
    with s.db() as c:
        n = s.user(c, req)
        groups = rows(
            c,
            "SELECT * FROM monthly WHERE name=? AND month=? ORDER BY spent DESC",
            n,
            month,
        )
        budgets = rows(c, "SELECT * FROM budgets WHERE name=? AND month=?", n, month)
        plans = {b["category"]: b["amount"] for b in budgets}
        for category in sorted(plans.keys() - {g["category"] for g in groups}):
            groups.append(
                dict(name=n, month=month, category=category, income=0, spent=0, count=0)
            )
        current = month == today.isoformat()[:7]
        actual = (
            dict(
                c.execute(
                    """SELECT category,-sum(amount) FROM entries
            WHERE name=? AND day BETWEEN ? AND ? AND amount<0 GROUP BY category""",
                    (n, str(day), str(today)),
                )
            )
            if current
            else {}
        )
        for g in groups:
            g["budget"] = plans.get(g["category"])
            g["estimate"] = (
                (actual.get(g["category"], 0) * days + today.day // 2) // today.day
                if current
                else None
            )
        return dict(
            groups=groups,
            period=dict(
                start=day,
                end=day.replace(day=days),
                through=today if current else None,
                days=days,
            ),
            items=rows(
                c,
                "SELECT day,category,title,amount FROM entries WHERE name=? AND substr(day,1,7)=? AND (?='' OR category=?) ORDER BY day,id LIMIT 50 OFFSET ?",
                n,
                month,
                category,
                category,
                page * 50,
            ),
        )
