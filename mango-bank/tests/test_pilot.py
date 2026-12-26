"""0.3 acceptance. No external network, personal records or real credentials."""

import datetime as dt
import json
import os
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from test_release import Lab, uid

import main
import payments
import settlement
import store as s


class Pilot(Lab):
    def get(self, client, path, **params):
        return client.get("/api/" + path, params=params).raise_for_status().json()

    def test_scopes_stale_tab_export_and_no_grant_union(self):
        second = self.add("second", True)
        bid = self.bill()
        self.bill(client=second)
        staff = self.add(
            "staff", False, "read/owner", "read/second", "export/owner", "issue/second"
        )
        self.assertFalse(self.get(staff, "state")["bills"])
        self.post(staff, "select", owner="owner")
        staff.headers["X-Mango-Shop"] = "owner"
        self.assertEqual(
            self.post(staff, "find", source="bills")["items"][0]["ref"], bid
        )
        self.assertEqual(
            staff.post(
                "/api/bills",
                json=dict(
                    key=uid(), amount=12, mode="demo", gateway="demo", title="Test"
                ),
            ).status_code,
            403,
        )
        link = dict(
            url="/api/find",
            json={"source": "bills", "download": True},
            headers={"X-Mango-Shop": "owner"},
        )
        self.assertIn(bid, staff.post(**link).text)
        self.post(staff, "select", owner="second")
        self.assertEqual(staff.get("/api/business").status_code, 409)
        del staff.headers["X-Mango-Shop"]
        self.assertEqual(staff.post(**link).status_code, 409)
        self.assertEqual(
            staff.get("/api/bills/" + bid + "?shop=owner").status_code, 409
        )
        staff.headers["X-Mango-Shop"] = "second"
        self.assertEqual(
            staff.post("/api/find", json={"download": True}).status_code, 403
        )
        self.assertEqual(self.post(staff, "find", q=bid)["items"], [])
        self.assertEqual(self.post(self.b, "find", q=bid)["items"], [])
        self.assertEqual(
            self.b.post("/api/find", json={"source": "bills"}).status_code, 403
        )
        self.assertEqual(
            self.b.post("/api/select", json={"owner": "owner"}).status_code, 403
        )

    def test_search_pins_csv_and_paging(self):
        self.post(self.a, "pins", actions=["find", "calendar", "issue"])
        self.assertNotIn("issue", self.get(self.b, "state")["pins"])
        self.assertEqual(
            self.a.post("/api/pins", json={"actions": ["find"] * 4}).status_code, 422
        )
        with s.db(True) as c:
            for i in range(105):
                main.insert(
                    c,
                    "owner",
                    dict(
                        day="2026-01-14",
                        title="=ТЕСТ" + str(i),
                        amount=-1123,
                        category="Кафе",
                    ),
                )
        self.assertTrue(self.post(self.a, "find", q="тест", page=1)["more"])
        self.assertEqual(len(self.post(self.a, "find", q="11,23", page=2)["items"]), 5)
        self.assertEqual(
            self.post(self.a, "find", q="тест", end="2026-01-13")["items"], []
        )
        csv = self.a.post(
            "/api/find", json=dict(q="тест", download=True, source="entries")
        ).text
        self.assertEqual(csv.count("'=ТЕСТ"), 105)
        self.assertEqual(self.post(self.b, "find", q="тест")["items"], [])

    def test_import_control_totals_and_partial_delete(self):
        text = "date;description;amount;category\n2026-01-02;Кофе;-9;Еда\n"
        for i, source in enumerate([text, text + "2026-01-03;Чай;-4;Еда\n"]):
            draft = self.post(self.a, "import", text=source)
            self.post(
                self.a,
                "import",
                text=source,
                confirm=draft["fingerprint"],
                overlap="skip",
            )
        x = self.get(self.a, "files")
        self.assertEqual(sum(i["balance"] for i in x["imports"]), -1300)
        self.assertEqual(sum(i["skipped"] for i in x["imports"]), 1)
        self.post(self.a, "entries/1/delete")
        self.assertEqual(
            sum(i["remaining"] for i in self.get(self.a, "files")["imports"]), 1
        )
        self.assertEqual(
            self.a.post("/api/import", json=dict(text=text)).status_code, 409
        )
        self.assertFalse(self.get(self.b, "files")["imports"])

    def test_goal_move_is_atomic(self):
        before = self.get(self.a, "state")

        def add(a):
            return self.post(
                a, "goals", title="Поездка", target=1000, deadline=main.today()
            )["id"]

        first, second, other = add(self.a), add(self.a), add(self.b)
        self.post(self.a, "goals/move", origin=0, dest=first, amount=700)
        self.post(self.a, "goals/move", origin=first, dest=second, amount=100)
        self.assertEqual(
            self.a.post(
                "/api/goals/move", json=dict(origin=first, dest=other, amount=200)
            ).status_code,
            409,
        )
        self.assertEqual(
            [g["monthly"] for g in self.get(self.a, "plans")["goals"]], [400, 900]
        )
        self.assertEqual(self.get(self.a, "state"), before)

    def test_deadlines_month_anchor_and_stop(self):
        def tick(day):
            self.enterContext(
                patch("personal.today", return_value=dt.date.fromisoformat(day))
            )
            settlement.tick()

        tick("2027-01-29")
        pid = self.post(
            self.a,
            "plans",
            kind="subscription",
            day="2027-01-31",
            title="Связь",
            amount=100,
        )["id"]
        self.post(
            self.a,
            "plans",
            kind="obligation",
            day="2027-02-01",
            title="Взнос",
            amount=100,
        )
        settlement.tick()
        settlement.tick()
        self.assertEqual(len(self.get(self.a, "state")["notices"]), 2)
        tick("2027-02-28")
        self.assertEqual(self.get(self.a, "plans")["calendar"][1]["day"], "2027-02-28")
        tick("2027-03-01")
        self.assertEqual(self.get(self.a, "plans")["calendar"][1]["day"], "2027-03-31")
        tick("2027-03-30")
        self.post(self.a, f"plans/{pid}/stop")
        tick("2027-04-29")
        self.assertEqual(len(self.get(self.a, "state")["notices"]), 1)

    def test_meeting_choice_no_reason(self):
        manager = self.add("manager", False, "manager")
        at = (s.now() // 1800 + 2) * 1800
        self.post(self.a, "schedule", at=at, channel="text")
        self.assertFalse(self.desk(self.b)["consultation"])
        self.post(self.a, "meeting/channel", channel="chat")
        self.assertEqual(self.desk(manager)["consultation"][0]["channel"], "chat")
        self.post(self.a, "meeting/channel", channel="")
        self.assertFalse(self.desk(manager)["consultation"])
        self.post(self.a, "schedule", at=0)
        self.assertEqual(
            self.a.post("/api/meeting/channel", json=dict(channel="chat")).status_code,
            409,
        )

    def pending(self):
        self.post(self.a, "guardian", helper="client")
        args = dict(key=uid(), recipient="client", amount=500, note="private")
        pid = self.post(self.a, "transfer", **args)["pending"]
        self.assertEqual(self.post(self.a, "transfer", **args)["pending"], pid)
        return args, pid

    def test_helper_no_history_race_and_replay(self):
        args, pid = self.pending()
        self.assertEqual(
            set(self.get(self.b, "guardian")["incoming"][0]),
            {"id", "owner", "recipient", "amount", "expires"},
        )
        self.assertEqual(
            self.a.post(
                "/api/guardian/" + pid, json=dict(decision="allow")
            ).status_code,
            404,
        )

        def allow(a):
            return a.post(
                "/api/guardian/" + pid, json=dict(decision="allow")
            ).status_code

        with ThreadPoolExecutor(2) as pool:
            self.assertEqual(
                sorted(pool.map(allow, [self.b, self.session("client")])), [200, 404]
            )
        self.assertIn("tx", self.post(self.a, "transfer", **args))
        self.assertEqual(self.get(self.a, "state")["balance"], 9999500)
        self.assertFalse(self.get(self.b, "guardian")["incoming"])

    def test_revoke_panic_and_freeze(self):
        args, pid = self.pending()
        self.post(self.a, "guardian", helper="")
        self.assertFalse(self.get(self.b, "guardian")["incoming"])
        self.assertEqual(self.a.post("/api/transfer", json=args).status_code, 409)
        _, pid = self.pending()
        other = self.session("owner")
        self.post(self.a, "card", frozen=True)
        self.assertEqual(
            self.b.post(
                "/api/guardian/" + pid, json=dict(decision="allow")
            ).status_code,
            409,
        )
        self.post(self.a, "security/panic")
        self.assertEqual(other.get("/api/state").status_code, 401)
        self.assertEqual(self.a.get("/api/state").status_code, 401)
        self.assertFalse(self.get(self.b, "guardian")["incoming"])
        self.assertTrue(self.get(self.session("owner"), "state")["user"]["frozen"])

    def test_reserve_and_comparable_days(self):
        self.post(self.a, "reserve", rate=7)
        bid = self.bill()
        self.post(self.a, "bills/" + bid + "/simulate", result="paid")
        self.assertEqual(self.get(self.a, "business")["income"][0]["reserve"], 287)
        with patch("business.today", return_value=dt.date(2026, 3, 31)):

            def record(day, amount=500, original=0):
                return self.post(
                    self.a,
                    "expenses",
                    key=uid(),
                    day=day,
                    title="Офис",
                    amount=amount,
                    original=original,
                )["id"]

            eid = record("2026-03-01")
            record("2026-03-31")
            record("2026-02-22")
            record("2026-03-15", 250, eid)
            self.assertEqual(
                self.a.post(
                    "/api/expenses",
                    json=dict(
                        key=uid(),
                        day="2026-03-18",
                        amount=300,
                        title="Повтор",
                        original=eid,
                    ),
                ).status_code,
                409,
            )
            result = self.get(self.a, "business")["periods"]
            self.assertEqual([r["total"] for r in result], [250, 500])
            self.assertEqual(result[0]["end"], "2026-03-28")
        self.assertEqual(self.b.get("/api/business").status_code, 403)

    def test_payroll_and_reviews(self):
        user = self.add("officer", False, "read/owner", "payroll/owner")
        args = dict(text="code;kopecks\nTEST-001;200", expected=200)
        self.assertTrue(self.post(user, "payroll", **args)["ok"])
        self.assertEqual(self.b.post("/api/payroll", json=args).status_code, 403)
        result = self.post(
            user, "payroll", text=args["text"] + "\nTEST-001;200\n1234;77", expected=400
        )
        self.assertEqual(len(result["errors"]), 3)
        rid = self.post(
            self.a, "reviews", party="Магазин", source="", reason="Нет сведений"
        )["id"]
        self.post(self.a, f"reviews/{rid}/remove", reason="Уточнили")
        self.assertEqual(
            self.get(self.a, "business")["reviews"][0]["removed_by"], "owner"
        )
        self.assertEqual(self.get(user, "business")["reviews"], [])
        self.assertEqual(self.get(self.a, "state")["balance"], 10000000)

    def test_order_support_document_visibility(self):
        bid = self.bill()

        def send():
            return self.post(
                self.a, "support", topic="payment", body="Проверить оплату", bill=bid
            )["id"]

        tid = send()
        due = self.get(self.a, "support/" + str(tid))["due"]
        self.assertEqual(send(), tid)
        self.assertEqual(self.get(self.a, "support/" + str(tid))["due"], due)
        self.assertEqual(self.get(self.a, "bills/" + bid)["ticket"], tid)
        with s.db(True) as c:
            c.execute("INSERT INTO documents VALUES(?,'request',1,'details')", (tid,))
        self.assertEqual(self.get(self.a, "files")["docs"][0]["ticket"], tid)
        self.assertFalse(self.get(self.b, "files")["docs"])
        self.assertEqual(
            self.b.get(f"/api/support/{tid}/documents/request/1").status_code, 404
        )

    def test_partner_separation_and_idempotency(self):
        tokens = ["t" * 40, "b" * 40]
        os.environ["BANK_PARTNERS_JSON"] = json.dumps(
            [
                dict(token=token, owner="owner", partner=name)
                for name, token in zip(["travel", "bot"], tokens)
            ]
        )

        def auth(i):
            return {"Authorization": "Bearer " + tokens[i]}

        path = "/api/partner/orders"
        args = dict(external="A-55", amount=123, title="Заказ")

        def send(i):
            return (
                self.b.post(path, headers=auth(i), json=args).raise_for_status().json()
            )

        self.assertEqual(self.b.post(path, json=args).status_code, 403)
        order = send(0)
        self.assertEqual(order, send(0))
        self.assertEqual(self.b.get(path + "/A-55", headers=auth(1)).status_code, 404)
        self.assertNotEqual(order["id"], send(1)["id"])
        self.assertEqual(order["mode"], "demo")
        self.assertEqual(
            self.b.post(path, headers=auth(0), json=dict(args, amount=456)).status_code,
            409,
        )
        self.post(self.a, f"bills/{order['id']}/simulate", result="paid")
        self.assertEqual(
            self.b.get(path + "/A-55", headers=auth(0)).json()["status"], "paid"
        )
        with s.db() as c:
            self.assertNotIn(
                tokens[0], str([tuple(v) for v in c.execute("SELECT * FROM audit")])
            )

    def test_link_and_public_return_expiration(self):
        with patch.object(
            payments, "checkout", return_value=("r1", "https://yoomoney.ru/link")
        ) as chk:
            b = self.post(
                self.a,
                "bills",
                title="Private",
                amount=1400,
                mode="test",
                gateway="yookassa",
                key=uid(),
            )
        token = chk.call_args.args[1][3].split("#")[1]
        self.assertEqual(
            set(self.post(self.b, "receipt", token=token)),
            {"amount", "mode", "gateway", "status", "checked"},
        )
        self.assertEqual(b["domain"], "yoomoney.ru")
        path = "/api/bills/" + b["id"]
        with patch.object(s, "now", return_value=b["expires"]):
            user = self.session("owner")
            self.assertIsNone(user.get(path).json()["url"])
            self.assertEqual(user.post(path + "/open", json={}).status_code, 404)
            self.assertEqual(
                user.post("/api/receipt", json=dict(token=token)).status_code, 404
            )
            self.assertEqual(user.get(path).json()["status"], "pending")

    def test_hook_replay_bad_amount_and_stale(self):
        secret = "x" * 40
        os.environ["BANK_YOOKASSA_HOOK"] = secret
        bid = self.bill(True)
        with s.db() as c:
            remote = c.execute(
                "SELECT remote FROM bills WHERE id=?", (bid,)
            ).fetchone()[0]
        reply = dict(
            id=remote,
            amount=dict(currency="RUB", value="41.00"),
            test=True,
            metadata=dict(order_id=bid),
            recipient=dict(account_id="501"),
            status="succeeded",
            paid=True,
        )

        def notify(data, key=secret):
            return self.a.post(
                "/hooks/yookassa/" + key,
                json=dict(
                    type="notification", event="payment." + data["status"], object=data
                ),
                headers={"X-Mango": ""},
            )

        self.assertEqual(notify(reply, "bad").status_code, 404)
        notify(dict(reply, amount=dict(currency="RUB", value="9.00")))
        with s.db() as c:
            self.assertFalse(c.execute("SELECT * FROM inbox").fetchall())
        notify(reply).raise_for_status()
        notify(reply)
        self.assertEqual(self.get(self.a, "bills/" + bid)["status"], "pending")
        with patch.object(payments, "call", return_value=reply) as call:
            settlement.tick()
            notify(reply)
            settlement.tick()
            self.assertEqual(call.call_count, 1)
        notify(dict(reply, status="canceled"))
        with patch.object(
            payments, "call", return_value=dict(reply, status="canceled")
        ):
            settlement.tick()
        b = self.get(self.a, "bills/" + bid)
        self.assertEqual(b["status"], "paid")
        self.assertFalse(b["url"])
        self.assertEqual(sum(e["event"] == "status.paid" for e in b["timeline"]), 1)

    def test_hook_recovers_unknown_only_after_verified_read(self):
        secret = "r" * 40
        os.environ["BANK_YOOKASSA_HOOK"] = secret
        with patch.object(payments, "checkout", side_effect=TimeoutError()) as send:
            args = dict(
                key=uid(), amount=200, mode="test", gateway="yookassa", title="Lost"
            )
            self.assertEqual(self.a.post("/api/bills", json=args).status_code, 502)
            b = self.post(self.a, "bills", **args)
            self.assertEqual(b["status"], "unknown")
            self.assertEqual(send.call_count, 1)
        answer = dict(
            id="payment-1",
            amount=dict(value="2.00", currency="RUB"),
            recipient=dict(account_id="501"),
            test=True,
            metadata=dict(order_id=b["id"]),
            status="succeeded",
            paid=True,
        )
        self.a.post(
            "/hooks/yookassa/" + secret,
            json=dict(type="notification", event="payment.succeeded", object=answer),
        ).raise_for_status()
        with (
            patch.object(s, "now", return_value=b["created"] + 61),
            patch.object(payments, "call", return_value=answer) as call,
        ):
            settlement.tick()
            self.assertEqual(call.call_args.args[0], payments.YK + "/payment-1")
        self.assertEqual(self.get(self.a, "bills/" + b["id"])["status"], "paid")
        refund = dict(
            status="succeeded",
            id="refund-1",
            payment_id=answer["id"],
            amount=answer["amount"],
        )
        self.a.post(
            "/hooks/yookassa/" + secret,
            json=dict(type="notification", event="refund.succeeded", object=refund),
        ).raise_for_status()
        with patch.object(payments, "call", side_effect=TimeoutError()):
            settlement.tick()
        with (
            patch.object(s, "now", return_value=b["created"] + 300),
            patch.object(
                payments,
                "call",
                return_value=dict(answer, refunded_amount=answer["amount"]),
            ),
        ):
            settlement.tick()
        self.assertEqual(self.get(self.a, "bills/" + b["id"])["status"], "refunded")
        self.assertFalse(self.get(self.a, "business")["income"])

    def test_snapshot_with_selected_shop(self):
        import recovery

        self.add("second", True)
        staff = self.add("staff", False, "read/owner", "read/second")
        self.post(staff, "select", owner="owner")
        self.pending()
        backup = recovery.snapshot("selected.sqlite")
        recovery.restore(backup, s.HOME / "restored")
        with patch.object(s, "HOME", s.HOME / "restored"), s.db() as c:
            self.assertFalse(c.execute("SELECT * FROM active_shop").fetchall())
            self.assertFalse(
                c.execute("SELECT * FROM permissions WHERE state='pending'").fetchall()
            )
            self.assertEqual(main.guardian(c, "owner"), "client")
