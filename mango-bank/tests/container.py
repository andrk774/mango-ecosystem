"""Feed to python - in a disposable container with a clean tmpfs /state and no network."""

import http.cookiejar
import json
import os
import subprocess
import sys
import time
import urllib.request as web
import uuid
from pathlib import Path

assert os.getenv("PAYMENT_MODE", "offline") == "offline"
assert Path("/state").is_dir() and not Path("/state/bank.db").exists()


def manage(*args):
    return subprocess.check_output([sys.executable, "manage.py", *args], text=True)


demo = dict(line.split() for line in manage("demo").splitlines())
if Path("/app/controls.py").exists():
    manage("grant", "alex", "hr")
server = subprocess.Popen(
    [sys.executable, "-m", "uvicorn", "main:app", "--port", "8470", "--no-access-log"]
)
try:
    base = "http://127.0.0.1:8470"
    cookie = web.build_opener(web.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(path, body=None):
        req = web.Request(
            base + path,
            None if body is None else json.dumps(body).encode(),
            headers={"X-Mango": "1", "Content-Type": "application/json"},
        )
        with cookie.open(req, timeout=4) as r:
            return json.load(r)

    for _ in range(100):
        try:
            health = call("/health")
            break
        except OSError:
            time.sleep(0.1)
    assert health == {"version": "0.5.0", "status": "ok"}
    call("/api/login", {"name": "alex", "password": demo["alex"]})
    assert call("/api/state")["gateways"] == {"demo": "demo"}
    import handbook

    assert len(handbook.index.candidates) == len(handbook.SOURCES)
    assert (
        call("/api/assistant", {"q": "Как работает прогноз Mango AI?"})["items"][0][
            "id"
        ]
        == "ai-forecast"
    )
    call(
        "/api/entries",
        dict(
            day=call("/api/state")["today"],
            title="Обед",
            category="Кафе",
            amount=-15450,
        ),
    )
    assert (
        call("/api/assistant", {"q": "Сколько я потратил на кафе?"})["spent"] == 15450
    )
    assert call("/api/assistant", {"mode": "forecast"})["spent"] == 15450
    assert call("/api/assistant", {"mode": "review"})["count"] == 0
    bid = call(
        "/api/bills",
        dict(
            key=str(uuid.uuid4()), title="Test", amount=125, gateway="demo", mode="demo"
        ),
    )["id"]
    call("/api/bills/" + bid + "/simulate", {"result": "paid"})
    assert call("/health/worker")["status"] == "ok"
    assert call("/api/bills/" + bid + "/fulfill", {}) == {"number": 1}
    assert (
        call("/api/bills/" + bid + "/payout", {"fee": 5, "amount": 120})["difference"]
        == 0
    )
    assert call("/api/desk")["shop"]["summary"][0]["total"] == 125
    assert call("/api/find", dict(source="bills", q="Test"))["items"][0]["ref"] == bid
    call("/api/reserve", dict(rate=10))
    assert call("/api/business")["income"][0]["reserve"] == 13
    goal = call(
        "/api/goals",
        dict(title="Test", deadline=call("/api/state")["today"], target=500),
    )["id"]
    call("/api/goals/move", dict(origin=0, dest=goal, amount=150))
    assert call("/api/plans")["goals"][0]["monthly"] == 350
    fid = call("/api/families", {"title": "Лето"})["id"]
    call("/api/families/" + fid + "/invite", {"login": "anna"})
    assert len(call("/api/families/" + fid)["members"]) == 1
    assert (
        call("/api/find", {"q": "кафе за прошлую неделю"})["parsed"][
            "category"
        ].casefold()
        == "кафе"
    )
    assert "period" in call("/api/report?month=" + call("/api/state")["today"][:7])
    assert isinstance(call("/api/subscriptions/suggestions"), list)
    manage("backup", "test.sqlite")
    assert json.loads(manage("drill", "/state/test.sqlite"))["totals"]["bills"] == [
        1,
        125,
    ]
    report = json.loads(manage("drill-latest", "--directory", "/state"))
    assert report["login"] and report["balances"] and report["relations"]
    print(
        "OK container, non-root uid",
        os.getuid(),
        health,
        "login, invoice, search, reserve, goal, family, suggestions, report, backup, restore",
    )
finally:
    server.terminate()
    server.wait(15)
