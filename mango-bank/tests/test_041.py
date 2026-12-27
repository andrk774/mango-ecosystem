"""Preview 0.4.1. Synthetic accounts and UTC calendar boundaries."""

import datetime as dt
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from unittest.mock import patch

from test_release import Lab, uid

import journal
import personal
import recovery
import store as s


class Household(Lab):
    def setUp(self):
        super().setUp()
        fid = self.post(self.a, "families", title="Лето")["id"]
        self.path = "families/" + fid
        self.url = "/api/" + self.path
        self.row = dict(
            key=uid(),
            day="2027-02-01",
            title="Поездка",
            category="Отдых",
            amount=-12550,
        )

    def invite(self, login="client"):
        return self.post(self.a, self.path + "/invite", login=login)["id"]

    def respond(self, invite, user=None, action="accept"):
        return (user or self.b).post(
            "/api/families/invitations/" + invite, json=dict(action=action)
        )

    def test_bound_to_recipient_and_no_private_data(self):
        other = self.add("other")
        self.post(
            self.a,
            "entries",
            **{k: v for k, v in self.row.items() if k != "key"} | {"title": "Секрет"},
        )
        self.post(self.a, self.path + "/entries", **self.row)
        ticket = self.invite()
        self.assertEqual(self.b.get("/api/state").json()["family_invites"], 1)
        self.assertEqual(self.respond(ticket, other).status_code, 404)
        self.assertEqual(self.b.get(self.url).status_code, 404)
        self.assertEqual(
            self.b.post(self.url + "/entries", json=self.row).status_code, 404
        )
        self.assertEqual(self.b.get("/api/families").json()["journals"], [])
        self.respond(ticket).raise_for_status()
        self.assertEqual(self.respond(ticket).status_code, 404)
        shared = self.b.get(self.url).raise_for_status().json()
        self.assertNotIn("Секрет", str(shared))
        self.assertEqual(shared["members"], [])
        self.assertEqual(shared["balance"], -12550)
        self.assertEqual(self.b.get("/api/state").json()["family_invites"], 0)
        self.assertEqual(
            self.b.post(self.url + "/invite", json={"login": "other"}).status_code, 404
        )
        for client in (self.a, self.b):
            self.assertEqual(self.post(client, "find", q="Поездка")["items"], [])
            self.assertNotIn("Поездка", client.get("/api/report?month=2027-02").text)
            self.assertNotIn("Поездка", client.get("/api/export?month=2027-02").text)
        self.assertEqual(self.post(self.b, "find", q="Секрет")["items"], [])
        self.assertEqual(self.b.get("/api/desk").json()["shop"], None)

    def test_revocation_decline_and_leave(self):
        old = self.invite()
        self.respond(old, action="decline").raise_for_status()
        ticket = self.invite()
        self.assertNotEqual(old, ticket)
        self.assertEqual(self.respond(old).status_code, 404)
        self.respond(ticket).raise_for_status()
        self.post(self.b, self.path + "/entries", **self.row)
        self.post(self.a, self.path + "/remove/" + ticket)
        self.assertEqual(self.b.get(self.url).status_code, 404)
        self.assertEqual(self.respond(ticket).status_code, 404)
        self.assertEqual(
            self.b.post(self.url + "/entries", json=self.row).status_code, 404
        )
        self.respond(self.invite()).raise_for_status()
        self.post(self.b, self.path + "/leave")
        self.assertEqual(self.b.get(self.url).status_code, 404)
        self.assertEqual(self.a.get(self.url).json()["balance"], self.row["amount"])

    def test_expiry_same_profile_type_and_freshness(self):
        s.account("demo", uid(), example=True)
        for name in ["owner", "demo", "absent"]:
            self.assertEqual(
                self.a.post(self.url + "/invite", json={"login": name}).status_code, 400
            )
        ticket = self.invite()
        with s.db(True) as c:
            c.execute("UPDATE family_access SET expires=?", (s.now(),))
        self.assertEqual(self.respond(ticket).status_code, 404)
        self.assertEqual(self.b.get("/api/families").json()["invites"], [])
        self.assertNotEqual(ticket, self.invite())
        with s.db(True) as c:
            c.execute("UPDATE confirmations SET at=at-301")
        self.assertEqual(
            self.a.post(self.url + "/invite", json={"login": "client"}).status_code, 428
        )

    def test_entry_replay_and_author(self):
        self.respond(self.invite()).raise_for_status()
        path = self.path + "/entries"
        with ThreadPoolExecutor(2) as pool:
            created = list(
                pool.map(
                    lambda client: self.post(client, path, **self.row),
                    [self.b, self.session("client")],
                )
            )
        self.assertEqual(created[0], created[1])
        self.assertEqual(
            self.b.post("/api/" + path, json=self.row | {"amount": 88}).status_code, 409
        )
        self.assertEqual(self.a.get(self.url).json()["balance"], self.row["amount"])
        delete = path + "/" + str(created[0]["id"]) + "/delete"
        self.assertEqual(self.a.post("/api/" + delete, json={}).status_code, 404)
        self.post(self.b, delete)
        self.assertEqual(self.a.get(self.url).json()["balance"], 0)

    def test_snapshot_drops_unclaimed_invites_only(self):
        self.add("third")
        self.respond(self.invite()).raise_for_status()
        self.invite("third")
        self.post(self.b, self.path + "/entries", **self.row)
        snap = recovery.snapshot("home.sqlite")
        with closing(sqlite3.connect(snap)) as c:
            self.assertEqual(
                list(c.execute("SELECT member FROM family_access")), [("client",)]
            )
            self.assertEqual(recovery.balances(c)[-1][0][1:], (1, -12550))
        with s.db() as c:
            self.assertEqual(
                c.execute("SELECT count(*) FROM family_access").fetchone()[0], 2
            )
        recovery.restore(snap, s.HOME / "isolated")


class PersonalInsights(Lab):
    path = "subscriptions/suggestions"

    def add_entry(self, day, title="Музыка", price=-1000, category="Медиа"):
        self.post(
            self.a, "entries", title=title, amount=price, day=day, category=category
        )

    def history(self):
        self.enterContext(
            patch.object(personal, "today", return_value=dt.date(2028, 3, 1))
        )
        self.add_entry("2027-12-31")
        self.add_entry("2028-01-31", "музыка", -1050)
        self.add_entry("2028-02-29", "МУЗЫКА", -1010)

    def suggestions(self):
        return self.a.get("/api/" + self.path).raise_for_status().json()

    def test_confirm_once_after_leap_day(self):
        self.history()
        (suggestion,) = self.suggestions()
        self.assertEqual(suggestion["day"], "2028-03-31")
        self.assertEqual(len(suggestion["evidence"]), 3)
        self.assertEqual(self.a.get("/api/plans").json()["calendar"], [])
        self.assertEqual(self.b.get("/api/" + self.path).json(), [])
        path = "/api/" + self.path + "/" + suggestion["id"]
        self.assertEqual(self.b.post(path, json=dict(accept=True)).status_code, 409)
        self.assertGreaterEqual(
            self.a.post(path, json=dict(accept="yes")).status_code, 400
        )
        with ThreadPoolExecutor(2) as pool:
            result = list(
                pool.map(
                    lambda client: client.post(
                        path, json=dict(accept=True)
                    ).status_code,
                    [self.a, self.session("owner")],
                )
            )
        self.assertEqual(sorted(result), [200, 409])
        (plan,) = self.a.get("/api/plans").json()["calendar"]
        self.assertEqual(
            (plan["amount"], plan["anchor"], plan["day"]), (1010, 31, "2028-03-31")
        )
        self.assertEqual(self.suggestions(), [])
        self.post(self.a, "plans/" + str(plan["id"]) + "/stop")
        self.assertEqual(self.suggestions(), [])

    def test_evidence_changes_and_decline(self):
        self.history()
        choice = self.path + "/" + self.suggestions()[0]["id"]
        with s.db(True) as c:
            c.execute("UPDATE entries SET amount=-1020 WHERE day='2028-02-29'")
        self.assertEqual(
            self.a.post("/api/" + choice, json={"accept": True}).status_code, 409
        )
        self.post(self.a, self.path + "/" + self.suggestions()[0]["id"], accept=False)
        self.assertEqual(self.suggestions(), [])
        self.assertEqual(self.a.get("/api/plans").json()["calendar"], [])

    def test_date_rollover_requires_new_confirmation(self):
        for day in ("2027-12-01", "2028-01-01", "2028-02-01"):
            for name in ("Кино", "Музыка"):
                self.add_entry(day, name)
        with patch.object(personal, "today", return_value=dt.date(2028, 3, 1)):
            first, second = self.suggestions()
            self.post(self.a, self.path + "/" + first["id"], accept=False)
        with patch.object(personal, "today", return_value=dt.date(2028, 3, 2)):
            (updated,) = self.suggestions()
            self.assertEqual(
                (updated["title"], updated["day"]), (second["title"], "2028-04-01")
            )
            self.assertEqual(
                self.a.post(
                    "/api/" + self.path + "/" + second["id"], json=dict(accept=True)
                ).status_code,
                409,
            )

    def test_false_positives(self):
        for title, end, amount in (
            ("Скачок", "2028-03-05", -1051),
            ("Доход", "2028-03-05", 1000),
            ("Пропуск", "2028-04-05", -1000),
            ("День", "2028-03-09", -1000),
            ("Дубль", "2028-03-05", -1000),
            ("Будущее", "2028-03-06", -1000),
        ):
            self.add_entry("2028-01-05", title)
            self.add_entry("2028-02-05", title)
            self.add_entry(end, title, amount)
        self.add_entry("2028-02-06", "Дубль")
        with patch.object(personal, "today", return_value=dt.date(2028, 3, 5)):
            self.assertEqual(self.suggestions(), [])
        with patch.object(personal, "today", return_value=dt.date(2028, 4, 5)):
            self.assertEqual([s["title"] for s in self.suggestions()], ["Будущее"])

    def test_week_boundary_editable_filters_and_csv(self):
        self.add_entry("2026-12-27", "Воскресенье", category="Кафе")
        self.add_entry("2026-12-28", "Первый", category="Кафе")
        self.add_entry("2027-01-03", "Последний", category="Кафе")
        self.add_entry("2027-01-03", "Кафе в заголовке", category="Покупки")
        self.add_entry("2027-01-04", "Сегодня", category="Кафе")
        with patch.object(personal, "today", return_value=dt.date(2027, 1, 4)):
            q = " КАФЕ  за прошлую неделю? "
            result = self.post(self.a, "find", q=q)
            self.assertEqual(
                result["parsed"],
                dict(q="", start="2026-12-28", end="2027-01-03", category="Кафе"),
            )
            self.assertEqual(
                [x["title"] for x in result["items"]], ["Последний", "Первый"]
            )
            csv = (
                self.a.post("/api/find", json=dict(q=q, download=True))
                .raise_for_status()
                .text
            )
            self.assertIn("Первый", csv)
            self.assertNotIn("Воскресенье", csv)
            self.assertNotIn("Кафе в заголовке", csv)
            amended = result["parsed"] | {"start": "2027-01-03", "literal": True}
            self.assertEqual(len(self.post(self.a, "find", **amended)["items"]), 1)
            self.assertIsNone(self.post(self.a, "find", q=q, literal=True)["parsed"])
            self.assertEqual(self.post(self.b, "find", q=q)["items"], [])

    def test_custom_category_free_text_and_periods(self):
        self.add_entry("2028-02-29", "Съёмка", category="Фотостудия")
        with patch.object(personal, "today", return_value=dt.date(2028, 3, 1)):
            for q in (
                "фотостудия вчера",
                "съёмка за прошлый месяц",
                "за последние 7 дней",
            ):
                self.assertEqual(len(self.post(self.a, "find", q=q)["items"]), 1, q)
            self.assertEqual(
                self.post(self.b, "find", q="фотостудия вчера")["parsed"]["category"],
                "",
            )
            self.assertEqual(self.post(self.a, "find", q="за этот месяц")["items"], [])
            self.assertIsNone(self.post(self.a, "find", q="вчерашние записи")["parsed"])

    def test_forecast_uses_elapsed_days_only(self):
        self.add_entry("2028-02-09")
        self.add_entry("2028-02-11", price=-5000)
        self.add_entry("2028-02-01", price=2700)
        with patch.object(journal, "utc_today", return_value=dt.date(2028, 2, 10)):
            report = self.a.get("/api/report?month=2028-02").raise_for_status().json()
            self.assertEqual(
                report["period"],
                dict(
                    start="2028-02-01", end="2028-02-29", days=29, through="2028-02-10"
                ),
            )
            (row,) = report["groups"]
            self.assertEqual(
                (row["income"], row["spent"], row["estimate"]), (2700, 6000, 2900)
            )
            self.assertIsNone(
                self.a.get("/api/report?month=2027-01").json()["period"]["through"]
            )
            self.assertEqual(self.a.get("/api/report?month=2028-13").status_code, 400)
