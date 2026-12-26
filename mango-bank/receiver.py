"""Single-run partner consumer. Use one SQLite file per partner and merchant."""

import json
import os
import re
import sqlite3
import urllib.request
from contextlib import closing


def apply(c, item):
    with c:
        c.execute(
            "CREATE TABLE IF NOT EXISTS received(id TEXT PRIMARY KEY,bill TEXT,status TEXT)"
        )
        c.execute(
            "CREATE TABLE IF NOT EXISTS orders(external TEXT PRIMARY KEY,bill TEXT,status TEXT)"
        )
        if c.execute(
            "INSERT OR IGNORE INTO received VALUES(?,?,?)",
            (item["id"], item["bill"], item["status"]),
        ).rowcount:
            c.execute(
                "INSERT INTO orders VALUES(?,?,?) ON CONFLICT(external) DO UPDATE SET status=excluded.status",
                (item["external"], item["bill"], item["status"]),
            )
            return True
        return False


class Direct(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def process(c, post):
    item = post("claim")["event"]
    if not item:
        return False
    if item["mode"] != "demo" or not re.fullmatch("[0-9a-f]{32}", item["id"]):
        raise ValueError("Некорректное событие")
    apply(c, item)
    post(item["id"] + "/ack")
    return True


if __name__ == "__main__":
    base = os.environ["MANGO_BANK_URL"].rstrip("/")
    if not re.fullmatch(r"https://[A-Za-z0-9.-]+(:[0-9]+)?", base):
        raise ValueError("Требуется HTTPS")

    def post(path):
        req = urllib.request.Request(
            base + "/api/partner/events/" + path,
            b"{}",
            headers={
                "Authorization": "Bearer " + os.environ["MANGO_PARTNER_TOKEN"],
                "Content-Type": "application/json",
                "X-Mango": "1",
            },
        )
        with urllib.request.build_opener(Direct).open(req, timeout=10) as resp:
            return json.loads(resp.read(65536))

    with closing(sqlite3.connect(os.environ["MANGO_EVENT_DB"])) as c:
        for _ in range(100):
            if not process(c, post):
                break
