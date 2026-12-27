"""Read-only personal journal analytics. Amounts are integer kopecks, days are UTC."""

import calendar
import datetime as dt
import re
from collections import Counter, defaultdict, deque

from controls import rows
from insights import month_day, month_index, normalize

PAGE = 10


def merchant(text):
    # Preserve digits and word boundaries. Never combine distinct accounts or invoices.
    return " ".join(re.findall(r"[^\W_]+", normalize(text)))


def median(values):
    ordered = sorted(values)
    mid = len(ordered) // 2
    return (
        (ordered[mid - 1] + ordered[mid] + 1) // 2
        if len(ordered) % 2 == 0
        else ordered[mid]
    )


def pace(spent, day):
    days = calendar.monthrange(day.year, day.month)[1]
    return (spent * days + day.day // 2) // day.day


def summary(c, n, start, end, term, direction, page):
    c.create_function("merchant_key", 1, merchant, deterministic=True)
    c.create_function("category_key", 1, normalize, deterministic=True)
    condition = {"spent": "amount<0", "income": "amount>0", "net": "1"}[direction]
    where = f"FROM entries WHERE name=? AND day BETWEEN ? AND ? AND {condition}"
    # An exact category takes precedence over a coincidental word in a merchant name.
    base = (n, str(start), str(end))
    params = base
    category = False
    if term:
        params = (*base, term)
        by_category = where + " AND category_key(category)=?"
        category = bool(
            c.execute("SELECT 1 " + by_category + " LIMIT 1", params).fetchone()
        )
        if category:
            where = by_category
        else:
            params = (*base, merchant(term))
            where += " AND instr(' '||merchant_key(title)||' ', ' '||?||' ')"
    totals = c.execute(
        "SELECT count(*),coalesce(sum(max(amount,0)),0),coalesce(-sum(min(amount,0)),0) "
        + where,
        params,
    ).fetchone()
    count, income, spent = totals
    items = rows(
        c,
        "SELECT id,day,category,title,amount "
        + where
        + " ORDER BY day DESC,id DESC LIMIT ? OFFSET ?",
        *params,
        PAGE,
        page * PAGE,
    )
    return dict(
        kind="summary",
        direction=direction,
        start=start,
        end=end,
        count=count,
        spent=spent,
        income=income,
        net=income - spent,
        items=items,
        term=term,
        category=category,
        more=(page + 1) * PAGE < count,
    )


def forecast(c, n, today):
    # Rolling origin. At each cutoff use three earlier months, never the target's tail.
    current = month_index(today)
    first = month_day(current, 1)
    daily = defaultdict(Counter)
    for d, spent in c.execute(
        """SELECT day,-sum(amount) FROM entries
          WHERE name=? AND day BETWEEN ? AND ? AND amount<0 GROUP BY day""",
        (n, str(month_day(current - 6, 1)), str(today)),
    ):
        day = dt.date.fromisoformat(d)
        daily[month_index(day)][day.day] = spent

    def training(target, cut):
        selected = []
        for m in range(target - 3, target):
            if not daily[m]:
                return []
            tail = sum(v for k, v in daily[m].items() if k > cut)
            selected.append(dict(month=month_day(m, 1).isoformat()[:7], remaining=tail))
        return selected

    history_error = pace_error = 0
    checks = []
    for m in range(current - 3, current):
        cutoff = month_day(m, today.day)
        if cutoff.day == calendar.monthrange(cutoff.year, cutoff.month)[1]:
            continue
        previous = training(m, cutoff.day)
        past = sum(v for d, v in daily[m].items() if d <= cutoff.day)
        if not previous or not past:
            continue
        actual = sum(daily[m].values())
        pred = past + median([x["remaining"] for x in previous])
        history_error += abs(actual - pred)
        pace_error += abs(actual - pace(past, cutoff))
        checks.append(
            dict(
                month=str(cutoff)[:7],
                actual=actual,
                history=pred,
                pace=pace(past, cutoff),
            )
        )
    validation = None
    if checks:
        validation = dict(
            month=checks[-1]["month"],
            history_error=history_error,
            pace_error=pace_error,
            checks=checks,
        )
    spent = sum(daily[current].values())
    samples = training(current, today.day)
    linear = pace(spent, today) if spent else None
    method = "pace" if spent else "insufficient"
    estimate = linear
    if spent and today.day == calendar.monthrange(today.year, today.month)[1]:
        method = "closed"
    elif spent and samples and checks and history_error < pace_error:
        estimate = spent + median([x["remaining"] for x in samples])
        method = "history"
    return dict(
        kind="forecast",
        start=first,
        end=today,
        days=calendar.monthrange(today.year, today.month)[1],
        spent=spent,
        method=method,
        pace=linear,
        estimate=estimate,
        samples=samples,
        validation=validation,
    )


def changes(c, n, today, category, page):
    current = month_index(today)
    # Compare only calendar days present in both months.
    old_start = month_day(current - 1, 1)
    old_end = month_day(current - 1, today.day)
    start = month_day(current, 1)
    end = today.replace(day=old_end.day)
    c.create_function("category_key", 1, normalize, deterministic=True)
    params = (
        n,
        str(old_start),
        str(old_end),
        str(start),
        str(end),
        category,
        normalize(category),
    )
    where = """ FROM entries WHERE name=? AND amount<0 AND
             (day BETWEEN ? AND ? OR day BETWEEN ? AND ?) AND (?='' OR category_key(category)=?)"""
    groups = rows(
        c,
        """SELECT min(category) AS category, -sum(CASE WHEN day<? THEN amount ELSE 0 END) previous,
         -sum(CASE WHEN day>=? THEN amount ELSE 0 END) current,count(*) count"""
        + where
        + " GROUP BY category_key(category)",
        str(start),
        str(start),
        *params,
    )
    count = sum(x.pop("count") for x in groups)
    previous = sum(x["previous"] for x in groups)
    present = sum(x["current"] for x in groups)
    for g in groups:
        g["delta"] = g["current"] - g["previous"]
    groups.sort(key=lambda g: -abs(g["delta"]))
    items = (
        rows(
            c,
            "SELECT id,title,category,day,amount"
            + where
            + " ORDER BY day DESC,id DESC LIMIT ? OFFSET ?",
            *params,
            PAGE,
            page * PAGE,
        )
        if category
        else []
    )
    return dict(
        kind="changes",
        start=start,
        end=end,
        previous_start=old_start,
        previous_end=old_end,
        previous=previous,
        current=present,
        delta=present - previous if (previous and present) or category else None,
        groups=groups if category else groups[page * PAGE : (page + 1) * PAGE],
        items=items,
        category=category,
        more=(page + 1) * PAGE < (count if category else len(groups)),
    )


def review(c, n, today, page):
    """Last 30 days. Compare with up to 50 previous charges in 90 days, excluding the same day."""
    start = today - dt.timedelta(days=29)
    history = defaultdict(lambda: deque(maxlen=50))
    signals = deque(maxlen=(page + 1) * PAGE)
    count = 0
    by_day = c.execute(
        """SELECT id,title,category,day,amount FROM entries
        WHERE name=? AND day BETWEEN ? AND ? AND amount<0 ORDER BY day,id""",
        (n, str(start - dt.timedelta(days=90)), str(today)),
    )
    from itertools import groupby

    for iso, group in groupby(by_day, key=lambda x: x["day"]):
        day = dt.date.fromisoformat(iso)
        charges = list(group)
        if day >= start:
            peers = defaultdict(list)
            for r in charges:
                key = merchant(r["title"]) or normalize(r["title"])
                peers[normalize(r["category"]), key, r["amount"]].append(r)
            baselines = {}
            for (cat, _, amount), transactions in peers.items():
                if cat not in baselines:
                    values = [v for d, v in history[cat] if (day - d).days <= 90]
                    center = median(values) if len(values) >= 5 else None
                    deviation = (
                        median([abs(v - center) for v in values])
                        if center is not None
                        else None
                    )
                    baselines[cat] = center, deviation, len(values)
                center, deviation, size = baselines[cat]
                unusual = center is not None and -amount >= max(
                    3 * center, center + 6 * deviation, center + 10000
                )
                if len(transactions) > 1 or unusual:
                    count += 1
                    signals.append(
                        dict(
                            transactions[-1],
                            duplicate_count=len(transactions),
                            baseline=center if unusual else None,
                            history_count=size,
                            examples=[
                                dict(id=x["id"], title=x["title"])
                                for x in transactions[:5]
                            ],
                        )
                    )
        for r in charges:
            history[normalize(r["category"])].append((day, -r["amount"]))
    from itertools import islice

    return dict(
        kind="review",
        start=start,
        end=today,
        count=count,
        items=list(islice(reversed(signals), page * PAGE, (page + 1) * PAGE)),
        more=(page + 1) * PAGE < count,
    )
