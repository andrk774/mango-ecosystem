"""First 20 priorities. Temporary databases, no real gateway credentials."""

import datetime as dt
import json
import os
import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from unittest.mock import patch

from test_release import Lab, uid

import main
import payments
import planning
import receiver
import recovery
import settlement
import store as s


class Merchant04(Lab):
    def get(self, path):
        return self.a.get("/api/" + path).raise_for_status().json()

    def test_fulfill_once_and_reopen(self):
        bid = self.bill()
        action = "bills/" + bid + "/fulfill"
        self.assertEqual(self.a.post("/api/" + action, json={}).status_code, 409)
        self.post(self.a, "bills/" + bid + "/simulate", result="paid")
        with ThreadPoolExecutor(2) as pool:
            results = list(
                pool.map(
                    lambda client: self.post(client, action),
                    [self.a, self.session("owner")],
                )
            )
        s.setup()
        self.assertEqual(results, [{"number": 1}] * 2)
        self.assertEqual(self.post(self.session("owner"), action), results[0])
        self.assertEqual(self.get("bills/" + bid)["number"], 1)
        self.assertEqual(self.b.post("/api/" + action, json={}).status_code, 403)

    def test_fresh_payment_required(self):
        bid = self.bill(True)
        with patch.object(payments, "reconcile", return_value="paid"):
            self.post(self.a, "bills/" + bid + "/check")
        with s.db(True) as c:
            c.execute("UPDATE checks SET checked=checked-901")
        self.assertEqual(
            self.a.post("/api/bills/" + bid + "/fulfill", json={}).status_code, 409
        )

    def test_refund_in_income_reserve_report_and_export(self):
        with patch.object(
            payments, "checkout", return_value=("p-1", "https://yoomoney.ru/test")
        ):
            bid = self.post(
                self.a,
                "bills",
                title="Заказ",
                amount=100000,
                key=uid(),
                gateway="yookassa",
                mode="test",
            )["id"]
        path = "bills/" + bid
        response = dict(
            id="p-1",
            paid=True,
            status="succeeded",
            test=True,
            metadata=dict(order_id=bid),
            recipient=dict(account_id="501"),
            amount=dict(currency="RUB", value="1000.00"),
        )
        self.post(self.a, "reserve", rate=10)
        for amount, expected in [("250.00", 75000), ("300.00", 70000)]:
            with patch.object(
                payments,
                "call",
                return_value=dict(
                    response, refunded_amount=dict(value=amount, currency="RUB")
                ),
            ):
                self.post(self.a, path + "/check")
            self.assertEqual(self.get(path)["net"], expected)
            self.assertEqual(self.desk(self.a)["shop"]["summary"][0]["total"], expected)
            self.assertEqual(
                self.get("business")["income"][0]["reserve"], expected // 10
            )
            self.assertIn(
                ";" + str(expected),
                self.a.get("/api/shop.csv?day=" + main.today()).text,
            )
        with patch.object(
            payments,
            "call",
            return_value=dict(
                response, refunded_amount=dict(value="10.00", currency="RUB")
            ),
        ):
            self.assertEqual(
                self.a.post("/api/" + path + "/check", json={}).status_code, 502
            )
        self.assertEqual(self.get(path)["net"], 70000)

    def test_unconfirmed_amount_and_overdue(self):
        bid = self.bill(True)
        with patch.object(payments, "reconcile", return_value="partial_refund"):
            self.post(self.a, "bills/" + bid + "/check")
        self.assertIsNone(self.get("business")["income"][0]["total"])
        self.assertIn("UNKNOWN", self.a.get("/api/shop.csv?day=" + main.today()).text)
        with s.db(True) as c:
            c.executemany(
                """INSERT INTO bills(id,k,name,title,amount,status,created,gateway,mode,store)
             VALUES(?,?,'owner','TEST',1,'unknown',?,'yookassa','test','501')""",
                [(str(i), uid(), s.now() - 901) for i in range(130)],
            )
            c.execute(
                "INSERT INTO checks(bill) SELECT id FROM bills WHERE status='unknown' AND id!='0'"
            )
        s.setup()
        data = self.get("attention")["issues"]
        self.assertEqual(len(data), 131)
        self.assertIsNone(self.get("bills/0")["checked"])
        self.assertTrue(
            all(
                row["reason"] and row["responsible"] == "owner" and "due" in row
                for row in data
            )
        )
        self.assertEqual(self.b.get("/api/attention").json()["issues"], [])

    def test_worker_is_independent(self):
        self.assertEqual(self.a.get("/health/worker").status_code, 503)
        settlement.tick()
        self.assertEqual(self.a.get("/health/worker").status_code, 200)
        with s.db(True) as c:
            c.execute("UPDATE heartbeat SET at=at-181")
        self.assertEqual(self.a.get("/health/worker").status_code, 503)
        self.assertEqual(self.a.get("/health").status_code, 200)

    def test_cart_and_payout(self):
        cart = dict(
            lines=[dict(title="Деталь", price=50005, quantity=2)],
            discount=11,
            delivery=1,
        )
        order = dict(
            cart=cart,
            title="Test",
            gateway="demo",
            mode="demo",
            amount=100000,
            key=uid(),
        )
        bid = self.post(self.a, "bills", **order)["id"]
        self.assertEqual(self.get("bills/" + bid)["cart"], cart)
        for bad, code in [
            (dict(amount=99999), 400),
            (dict(cart=None), 409),
            (dict(cart=dict(cart, discount=12, delivery=2)), 409),
        ]:
            self.assertEqual(
                self.a.post("/api/bills", json={**order, **bad}).status_code, code
            )
        self.post(self.a, "bills/" + bid + "/simulate", result="paid")
        for amount, delta in [(97000, 500), (97500, 0)]:
            r = self.post(self.a, "bills/" + bid + "/payout", amount=amount, fee=2500)
            self.assertEqual(r["difference"], delta)
            self.assertEqual(bool(self.get("attention")["issues"]), bool(delta))

    def test_partner_lost_ack(self):
        os.environ["BANK_PARTNERS_JSON"] = json.dumps(
            [
                dict(token=x * 40, owner="owner", partner=k)
                for x, k in [("A", "travel"), ("B", "bot")]
            ]
        )
        path = "/api/partner/"
        auth = lambda token: {"Authorization": "Bearer " + token * 40}
        bid = self.b.post(
            path + "orders",
            headers=auth("A"),
            json=dict(external="TR1", title="Комиссия", amount=1500),
        ).json()["id"]
        self.post(self.a, "bills/" + bid + "/simulate", result="paid")

        def post(p, token="A"):
            return (
                self.b.post(path + "events/" + p, json={}, headers=auth(token))
                .raise_for_status()
                .json()
            )

        self.assertIsNone(post("claim", "B")["event"])
        store = s.HOME / "consumer.db"
        with closing(sqlite3.connect(store)) as c:

            def lose(p):
                if p != "claim":
                    raise TimeoutError()
                return post(p)

            self.assertRaises(TimeoutError, receiver.process, c, lose)
            eid = c.execute("SELECT id FROM received").fetchone()[0]
        self.assertIsNone(post("claim")["event"])
        self.assertEqual(
            self.b.post(
                path + "events/" + eid + "/ack", json={}, headers=auth("B")
            ).status_code,
            404,
        )
        s.setup()
        with s.db(True) as c:
            c.execute("UPDATE delivery SET due=1")
        self.assertEqual(self.get("attention")["issues"][0]["id"], bid)
        with closing(sqlite3.connect(store)) as c:
            self.assertTrue(receiver.process(c, post))
            self.assertEqual(c.execute("SELECT id FROM received").fetchall(), [(eid,)])
            self.assertEqual(
                c.execute("SELECT external,status FROM orders").fetchall(),
                [("TR1", "paid")],
            )
        self.assertFalse(self.get("attention")["issues"])
        self.assertIsNone(post("claim")["event"])

    def test_access_freshness_and_scope(self):
        args = dict(name="client", role="read", grant=True)
        with s.db(True) as c:
            c.execute("UPDATE confirmations SET at=at-301")
        for path, data in [("guardian", {"helper": "client"}), ("shop/grants", args)]:
            self.assertEqual(self.a.post("/api/" + path, json=data).status_code, 428)
        self.a = self.session("owner")
        self.post(self.a, "shop/grants", **args)
        staff = self.session("client")
        self.assertEqual(
            staff.post("/api/shop/grants", json=dict(args, name="owner")).status_code,
            403,
        )
        self.assertEqual(
            self.a.post("/api/shop/grants", json=dict(args, role="ops")).status_code,
            403,
        )
        self.post(self.a, "shop/grants", **dict(args, grant=False))
        self.assertEqual(staff.get("/api/state").status_code, 401)

    def test_search_body(self):
        self.assertEqual(self.a.get("/api/find").status_code, 405)
        for term in ["Куропаткин", "TRAVEL-648129"]:
            with self.assertLogs("httpx", level="INFO") as logs:
                response = self.a.post("/api/find", json=dict(q=term, download=True))
                response.raise_for_status()
            self.assertNotIn(term, str(logs.output) + str(response.headers))
            self.assertFalse(response.request.url.query)
        with s.db() as c:
            self.assertNotIn(
                term, str(list(map(tuple, c.execute("SELECT * FROM audit"))))
            )

    def test_merge_and_sla(self):
        def send(client, topic, body):
            return self.post(client, "support", topic=topic, body=body)["id"]

        a = send(self.a, "payment", "Первый вопрос")
        b = send(self.a, "payment", "Продолжение")
        with s.db(True) as c:
            c.execute("UPDATE tickets SET due=10101 WHERE id=?", (a,))
        target = "support/" + str(b)
        for other in [
            send(self.a, "general", "Общее"),
            send(self.b, "payment", "Чужое"),
        ]:
            self.assertIn(
                self.a.post(
                    "/api/" + target + "/merge", json={"source": other}
                ).status_code,
                [404, 409],
            )
        self.post(self.a, target + "/merge", source=a)
        updated = self.get(target)
        self.assertEqual(updated["due"], 10101)
        self.assertEqual(
            [x["body"] for x in updated["messages"][:2]],
            ["Первый вопрос", "Продолжение"],
        )
        self.assertEqual(
            self.get("support/" + str(a))["linked"], [dict(source=a, target=b)]
        )
        self.assertEqual([x["id"] for x in self.get("attention")["tickets"]], [b])


class Personal04(Lab):
    def test_wallets_moves_and_daily(self):
        def wallet(client, name, opening):
            return self.post(client, "wallets", title=name, opening=opening)["id"]

        left, right = wallet(self.a, "Карта", 1000000), wallet(self.a, "Кошелёк", 0)
        other = wallet(self.b, "Счёт", 1000000)
        before = self.a.get("/api/state").json()["totals"]
        args = dict(key=uid(), src=left, dst=right, amount=500000)
        for i in range(2):
            self.post(self.a, "wallets/move", **args)
        self.assertEqual(
            [r["balance"] for r in self.a.get("/api/wallets").json()], [500000, 500000]
        )
        self.assertEqual(self.a.get("/api/state").json()["totals"], before)
        for bad in [
            dict(amount=100),
            dict(key=uid(), dst=other),
            dict(key=uid(), amount=500001),
        ]:
            self.assertIn(
                self.a.post("/api/wallets/move", json={**args, **bad}).status_code,
                [400, 409],
            )
        with patch.object(planning, "today", return_value=dt.date(2028, 1, 31)):
            with s.db(True) as c:
                c.execute(
                    "INSERT INTO plans(owner,day,title,kind,amount,anchor) VALUES('owner','2028-01-31','Абонемент','subscription',90000,31)"
                )
            estimate = self.post(self.a, "daily", payday="2028-03-01", reserve=100000)
            self.assertEqual(
                [x["day"] for x in estimate["items"]], ["2028-01-31", "2028-02-29"]
            )
            self.assertEqual(estimate["daily"], 24000)
        recovery.snapshot("backup.sqlite")
        report = recovery.latest(s.HOME)
        self.assertTrue(all(report[k] for k in ("balances", "relations", "login")))

    def test_pause_then_helper(self):
        d = dict(key=uid(), recipient="client", amount=8000000)
        pid = self.post(self.a, "transfer", **d)["hold"]
        self.assertEqual(self.post(self.a, "transfer", **d)["hold"], pid)
        path = "holds/" + pid
        self.assertEqual(
            self.a.post("/api/" + path, json=dict(action="confirm")).status_code, 409
        )
        self.assertEqual(
            self.b.post("/api/" + path, json=dict(action="cancel")).status_code, 404
        )
        self.post(self.a, path, action="cancel")
        self.assertEqual(self.a.post("/api/transfer", json=d).status_code, 409)
        self.add("helper")
        self.post(self.a, "guardian", helper="helper")
        pid = self.post(self.a, "transfer", **dict(d, key=uid()))["hold"]
        with s.db(True) as c:
            c.execute("UPDATE holds SET ready=1")
        self.assertIn("pending", self.post(self.a, "holds/" + pid, action="confirm"))
        self.assertEqual(self.a.get("/api/state").json()["balance"], 10000000)

    def test_pause_commit_exactly_once(self):
        d = dict(key=uid(), recipient="client", amount=8000000)
        pid = self.post(self.a, "transfer", **d)["hold"]
        with s.db(True) as c:
            c.execute("UPDATE holds SET ready=1")
        resp = self.post(self.a, "holds/" + pid, action="confirm")
        self.assertEqual(self.post(self.a, "transfer", **d), resp)
        self.assertEqual(self.a.get("/api/state").json()["balance"], 2000000)

    def test_undo_does_not_delete_other_rows(self):
        for value in [
            "2026-01-01;Альфа;1;Дом\n2026-01-02;Бета;2;Дом",
            "2026-01-03;Гамма;3;Дом",
        ]:
            text = "date;description;amount;category\n" + value
            self.post(
                self.a,
                "import",
                text=text,
                confirm=self.post(self.a, "import", text=text)["fingerprint"],
            )
        with s.db() as c:
            batch = c.execute("SELECT batch FROM entries WHERE id=1").fetchone()[0]
        path = "imports/" + batch + "/undo"
        first = self.post(self.a, path)
        self.post(
            self.a,
            "entries/1/edit",
            day="2026-01-01",
            amount=130,
            title="Изменено",
            category="Дом",
        )
        self.assertEqual(
            self.a.post("/api/" + path, json={"confirm": first["confirm"]}).status_code,
            409,
        )
        self.assertEqual(self.b.post("/api/" + path, json={}).status_code, 404)
        preview = self.post(self.a, path)
        self.assertEqual(len(preview["edited"]), 1)
        self.assertEqual(
            self.a.post(
                "/api/" + path, json={"confirm": preview["confirm"]}
            ).status_code,
            409,
        )
        self.assertEqual(
            self.post(self.a, path, confirm=preview["confirm"], edits="keep")[
                "deleted"
            ],
            1,
        )
        with s.db() as c:
            self.assertEqual(
                [
                    tuple(r)
                    for r in c.execute("SELECT id,amount FROM entries ORDER BY id")
                ],
                [(1, 130), (3, 300)],
            )
