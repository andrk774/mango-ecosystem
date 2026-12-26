from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import sys
import uuid
import unittest
import tempfile
from unittest.mock import patch
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main  # noqa: E402
import store as db  # noqa: E402
import payments  # noqa: E402


def uid():
    return str(uuid.uuid4())


class Bank(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.enterContext(patch.object(db, "HOME", Path(tmp.name)))
        self.enterContext(patch.object(db, "SECURE", True))
        self.enterContext(
            patch.dict(
                os.environ,
                BANK_HTTPS="1",
                PAYMENT_MODE="test",
                MANGO_ORIGIN="https://bank.example.org",
                ENABLE_LIVE_PAYMENTS="0",
                YOOKASSA_SHOP_ID="1421",
                YOOKASSA_SECRET_KEY="test_placeholder",
                TBANK_TERMINAL_KEY="FakeDEMO",
                TBANK_PASSWORD="placeholder",
            )
        )
        db.setup()
        self.a, self.b = self.clients = [
            TestClient(
                main.app, base_url="https://bank.example.org", headers={"X-Mango": "1"}
            )
            for _ in range(2)
        ]
        for user, c in zip(["alice", "bob"], self.clients):
            pwd = uid()
            db.account(user, pwd, merchant=user == "alice")
            c.post("/api/login", json=dict(name=user, password=pwd)).raise_for_status()
        self.tx = dict(amount=7600000, key=uid(), recipient="bob")
        self.charge = dict(
            amount=1057, key=uid(), title="Заказ", mode="test", gateway="yookassa"
        )

    def state(self, c=None):
        return (c or self.a).get("/api/state").raise_for_status().json()

    def bill(self, d=None):
        return self.a.post("/api/bills", json=d or self.charge)

    def test_access(self):
        self.assertEqual(
            self.a.post(
                "/api/card",
                json={"frozen": True},
                headers={"Origin": "https://fake.org"},
            ).status_code,
            403,
        )
        self.assertEqual(self.b.post("/api/bills", json=self.charge).status_code, 403)
        self.a.post("/api/logout", json={}).raise_for_status()
        self.assertEqual(self.a.get("/api/state").status_code, 401)

    def test_double_submit(self):
        for _ in range(2):
            self.a.post("/api/transfer", json=self.tx).raise_for_status()
        self.assertEqual(
            [self.state(c)["balance"] for c in self.clients], [2400000, 17600000]
        )
        self.assertEqual(
            self.a.post("/api/transfer", json=dict(self.tx, amount=2)).status_code, 409
        )
        with db.db() as c:
            self.assertEqual(
                c.execute(
                    "SELECT sum(amount) FROM ledger WHERE counterparty IS NOT NULL"
                ).fetchone()[0],
                0,
            )

    def test_concurrent(self):
        def send(i):
            c = TestClient(
                main.app,
                base_url="https://bank.example.org",
                headers={"X-Mango": "1"},
                cookies=self.a.cookies,
            )
            return c.post("/api/transfer", json=dict(self.tx, key=uid())).status_code

        with ThreadPoolExecutor(2) as pool:
            statuses = list(pool.map(send, range(2)))
        self.assertEqual(sorted(statuses), [200, 409])
        self.assertEqual(self.state()["balance"], 2400000)

    def test_card(self):
        for d in [
            dict(self.tx, amount=1.1),
            dict(self.tx, amount=0),
            dict(self.tx, amount=-1),
            dict(self.tx, recipient="alice"),
        ]:
            self.assertGreaterEqual(
                self.a.post("/api/transfer", json=d).status_code, 400
            )
        self.a.post("/api/transfer/preview", json=self.tx).raise_for_status()
        self.a.post("/api/card", json=dict(frozen=True)).raise_for_status()
        self.assertEqual(self.a.post("/api/transfer", json=self.tx).status_code, 409)

    def test_finance(self):
        args = dict(day=main.today(), title="=SUM(A1)", amount=-321, category="Еда")
        self.a.post("/api/entries", json=args).raise_for_status()
        m = main.today()[:7]
        self.a.post(
            "/api/budgets", json=dict(month=m, amount=500, category="Еда")
        ).raise_for_status()
        state = self.state()
        self.assertEqual(
            (state["totals"]["spent"], state["budgets"][0]["amount"], state["balance"]),
            (321, 500, 10000000),
        )
        self.assertIn("'=SUM", self.a.get("/api/export?month=" + m).text)
        self.assertFalse(self.state(self.b)["entries"])
        url = f"/api/entries/{state['entries'][0]['id']}/delete"
        self.assertEqual(self.b.post(url, json={}).status_code, 404)
        self.a.post(url, json={}).raise_for_status()
        self.assertEqual(self.state()["totals"]["spent"], 0)

    def test_import(self):
        text = (
            "date;description;amount;category\n" + main.today() + ";Оплата;-19,07;Еда\n"
        )

        def load(raw, code=""):
            return self.a.post("/api/import", json={"text": raw, "confirm": code})

        check = load(text).json()
        self.assertEqual(check["total"], -1907)
        self.assertFalse(self.state()["entries"])
        self.assertEqual(load(text + "bad\n", check["fingerprint"]).status_code, 400)
        self.assertEqual(
            load(text.replace("19", "18"), check["fingerprint"]).status_code, 409
        )
        load(text, check["fingerprint"]).raise_for_status()
        self.assertEqual(load(text).status_code, 409)
        self.assertEqual(self.state()["totals"]["spent"], 1907)

    def test_demo_only(self):
        with db.db(True) as c:
            c.execute("UPDATE profiles SET example=1 WHERE name='alice'")
        self.assertEqual(self.state()["gateways"], {"demo": "demo"})
        self.assertEqual(self.a.post("/api/transfer", json=self.tx).status_code, 404)
        self.assertEqual(self.bill().status_code, 409)
        r = self.bill(dict(self.charge, mode="demo", gateway="demo")).json()
        uri = f"/api/bills/{r['id']}/simulate"
        self.a.post(uri, json={"result": "paid"}).raise_for_status()
        self.assertEqual(
            self.a.post(uri, json={"result": "cancelled"}).status_code, 409
        )
        self.assertEqual(self.state()["balance"], 10000000)

    def test_live_guards(self):
        with patch.dict(
            os.environ, PAYMENT_MODE="live", YOOKASSA_SECRET_KEY="live_placeholder"
        ):
            self.assertEqual(self.state()["gateways"], {"demo": "demo"})
            os.environ["ENABLE_LIVE_PAYMENTS"] = "1"
            self.assertNotIn("tbank", self.state()["gateways"])
            self.assertEqual(self.bill(dict(self.charge, mode="live")).status_code, 403)
            self.assertEqual(self.bill().status_code, 409)

    def test_yookassa(self):
        replies = []

        def send(url, body, headers):
            self.assertEqual(url, payments.YK)
            self.assertEqual(headers["Idempotence-Key"], body["metadata"]["order_id"])
            self.assertEqual(body["amount"]["value"], "10.57")
            reply = dict(
                body,
                id="yo-1",
                test=True,
                status="pending",
                recipient={"account_id": "1421"},
                confirmation={"confirmation_url": "https://yoomoney.ru/checkout/one"},
            )
            replies.append(reply)
            return reply

        with patch.object(payments, "call", side_effect=send):
            r = self.bill().raise_for_status().json()
            self.assertEqual(r, self.bill().json())
        self.assertEqual(len(replies), 1)
        self.a.get("/return?paid=true")
        self.assertEqual(self.state()["bills"][0]["status"], "pending")
        prefix = f"/api/bills/{r['id']}"
        self.assertEqual(
            self.a.post(prefix + "/simulate", json=dict(result="paid")).status_code, 409
        )
        self.assertEqual(self.b.post(prefix + "/check", json={}).status_code, 403)
        reply = dict(replies[0], status="succeeded", paid=True)
        for patch_data in [
            dict(id="other"),
            dict(amount={"value": "0.10", "currency": "RUB"}),
            dict(test=False),
            dict(metadata={"order_id": "other"}),
            dict(recipient={"account_id": "9999"}),
        ]:
            with patch.object(payments, "call", return_value=dict(reply, **patch_data)):
                self.assertEqual(
                    self.a.post(prefix + "/check", json={}).status_code, 502
                )
        with patch.object(payments, "call", return_value=reply):
            self.assertEqual(
                self.a.post(prefix + "/check", json={}).json()["status"], "paid"
            )
        self.assertEqual(self.state()["balance"], 10000000)

    def test_tbank(self):
        seen = {}

        def send(url, body):
            self.assertNotIn("Password", body)
            self.assertTrue(body["Token"])
            self.assertTrue(url.startswith(payments.TB))
            if url.endswith("Init"):
                self.assertEqual(body["Amount"], 1057)
                seen.update(body)
            else:
                self.assertEqual(body["PaymentId"], "42")
            return dict(
                Success=True,
                ErrorCode="0",
                OrderId=seen["OrderId"],
                TerminalKey="FakeDEMO",
                Amount=1057,
                Status="CONFIRMED",
                PaymentId="42",
                PaymentURL="https://securepay.tbank.ru/mock",
            )

        with patch.object(payments, "call", side_effect=send):
            r = self.bill(dict(self.charge, gateway="tbank")).raise_for_status().json()
            res = self.a.post(f"/api/bills/{r['id']}/check", json={})
            self.assertEqual(res.json()["status"], "paid")

    def test_lost_response(self):
        with patch.object(payments, "call", side_effect=TimeoutError()) as mock:
            self.assertEqual(self.bill().status_code, 502)
            self.assertEqual(self.bill().json()["status"], "unknown")
            self.assertEqual(mock.call_count, 1)

    def test_bad_payment_url(self):
        def forged(url, body):
            return dict(
                body,
                PaymentId="1",
                Success=True,
                ErrorCode="0",
                PaymentURL="https://securepay.tbank.ru.fake.invalid/a",
            )

        with patch.object(payments, "call", side_effect=forged):
            self.assertEqual(
                self.bill(dict(self.charge, gateway="tbank")).status_code, 502
            )
        self.assertIsNone(self.state()["bills"][0]["url"])

    def test_identity(self):
        import jwt
        import json
        import identity

        s = db
        from cryptography.hazmat.primitives.asymmetric import rsa
        from urllib.parse import urlsplit, parse_qs

        private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public = dict(
            json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private.public_key())),
            kid="one",
        )
        issuer = "https://id.example.org/realms/mango-ecosystem"
        origin = "https://bank.example.org"
        client = "mango-bank"
        with (
            patch.dict(
                os.environ,
                MANGO_CLIENT_ID=client,
                MANGO_ORIGIN=origin,
                MANGO_CLIENT_SECRET="secret" * 7,
                MANGO_ISSUER=issuer,
            ),
            patch.object(s, "SECURE", True),
        ):
            s.account("remote", subject="sub-123")
            web = TestClient(main.app, base_url=origin, follow_redirects=False)
            for bad in ("nonce", "sub", "aud", "iss", None):
                loc = web.get("/auth/start").headers["location"]
                query = parse_qs(urlsplit(loc).query)
                self.assertEqual(query["code_challenge_method"], ["S256"])
                claims = dict(
                    sub="sub-123",
                    iss=issuer,
                    aud=client,
                    nonce=query["nonce"][0],
                    iat=s.now(),
                    exp=s.now() + 60,
                )
                if bad:
                    claims[bad] = "wrong"
                token = jwt.encode(
                    claims, private, algorithm="RS256", headers={"kid": "one"}
                )
                uri = "/auth/callback?state=" + query["state"][0] + "&code=x"
                self.assertEqual(self.a.get(uri).status_code, 403)
                with patch.object(
                    identity,
                    "fetch",
                    side_effect=[{"id_token": token}, {"keys": [public]}],
                ) as f:
                    self.assertEqual(web.get(uri).status_code, 403 if bad else 303)
                    verifier = f.call_args_list[0].args[1]["code_verifier"]
                    import base64
                    import hashlib

                    self.assertEqual(
                        base64.urlsafe_b64encode(
                            hashlib.sha256(verifier.encode()).digest()
                        )
                        .decode()
                        .rstrip("="),
                        query["code_challenge"][0],
                    )
                self.assertEqual(web.get(uri).status_code, 403)
            self.assertEqual(web.get("/api/state").json()["user"]["name"], "remote")
