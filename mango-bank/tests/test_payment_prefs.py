"""Personal payment shortcuts are drafts and never change any balance."""

from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

from test_release import Lab, uid

import payment_prefs
import store as s

BASE = "/api/payment-prefs"
FAVORITE = BASE + "/favorite"
TEMPLATES = BASE + "/templates"
EMPTY = {"favorites": [], "templates": []}
TRANSFER = dict(
    kind="transfer", target="client", label="На обед", amount=15055, note="Ужин"
)
SERVICE = dict(kind="service", target="city-tv", label="Телевидение", amount=56000)


class PaymentPreferences(Lab):
    def prefs(self, client):
        return client.get(BASE).raise_for_status().json()

    def save(self, client, **data):
        return client.post(TEMPLATES, json=data).raise_for_status().json()

    def favorite(self, client, target, saved=True):
        return client.post(
            FAVORITE, json=dict(target=target, saved=saved)
        ).raise_for_status().json()

    def test_persistent_personal_drafts_without_money_movement(self):
        self.assertEqual(self.prefs(self.a), EMPTY)
        self.favorite(self.a, "cell")
        self.favorite(self.a, "city-tv")
        self.favorite(self.a, "city-tv")
        self.save(self.a, **TRANSFER)
        prefs = self.save(self.a, **SERVICE)
        self.assertEqual(prefs["favorites"], ["city-tv", "cell"])
        service, transfer = prefs["templates"]
        self.assertEqual(service, dict(SERVICE, id=service["id"], note=""))
        self.assertEqual(transfer, dict(TRANSFER, id=transfer["id"]))
        s.setup()
        self.assertEqual(self.prefs(self.session("owner")), prefs)
        self.assertEqual(self.prefs(self.b), EMPTY)
        with s.db() as c:
            self.assertEqual(c.execute("SELECT count(*) FROM ledger").fetchone()[0], 2)
            self.assertFalse(c.execute("SELECT 1 FROM bills").fetchone())
            self.assertFalse(c.execute("SELECT 1 FROM entries").fetchone())
        self.assertEqual(self.favorite(self.a, "cell", False)["favorites"], ["city-tv"])
        self.assertEqual(self.favorite(self.a, "cell", False)["favorites"], ["city-tv"])
        deleted = self.a.post(f"{TEMPLATES}/{transfer['id']}/delete", json={})
        self.assertEqual(
            deleted.json(), dict(favorites=["city-tv"], templates=[service])
        )
        self.assertEqual(self.prefs(self.a), deleted.json())

    def test_limits_roll_back_and_deleted_id_is_not_reused(self):
        with patch.object(payment_prefs, "LIMIT", 1):
            self.favorite(self.a, "cell")
            saved = self.save(self.a, **TRANSFER)
            self.assertEqual(self.save(self.a, **TRANSFER), saved)
            self.assertEqual(self.favorite(self.a, "cell"), saved)
            r = self.a.post(FAVORITE, json={"target": "city-tv", "saved": True})
            self.assertEqual(r.status_code, 409)
            self.assertEqual(self.a.post(TEMPLATES, json=SERVICE).status_code, 409)
            self.assertEqual(self.prefs(self.a), saved)
            tid = saved["templates"][0]["id"]
            url = f"{TEMPLATES}/{tid}/delete"
            self.a.post(url, json={}).raise_for_status()
            saved = self.save(self.a, **SERVICE)
            self.assertEqual(self.a.post(url, json={}).status_code, 404)
            self.assertEqual(self.prefs(self.a), saved)
            self.save(self.b, **SERVICE)

    def test_login_personal_scope_and_stale_tabs(self):
        saved = self.save(self.a, **SERVICE)
        tid = saved["templates"][0]["id"]
        staff = self.add("staff", False, "read/owner")
        self.post(staff, "select", owner="owner")
        staff.headers["X-Mango-Shop"] = "owner"
        self.assertEqual(self.prefs(staff), EMPTY)
        self.save(staff, **SERVICE)
        self.favorite(staff, "city-tv")
        self.assertEqual(
            staff.post(f"{TEMPLATES}/{tid}/delete", json={}).status_code, 404
        )
        self.assertEqual(self.prefs(self.a), saved)
        staff.headers["X-Mango-User"] = "owner"
        self.assertEqual(staff.get(BASE).status_code, 409)
        self.assertEqual(staff.post(TEMPLATES, json=TRANSFER).status_code, 409)
        self.post(self.a, "logout")
        self.assertEqual(self.a.get(BASE).status_code, 401)
        self.assertEqual(self.a.post(TEMPLATES, json=SERVICE).status_code, 401)

    def test_recipient_and_inputs(self):
        s.account("example", uid(), example=True)
        for target, code in (("owner", 400), ("absent", 404), ("example", 404)):
            r = self.a.post(TEMPLATES, json=dict(TRANSFER, target=target))
            self.assertEqual(r.status_code, code)
        for change in (
            dict(amount=0),
            dict(amount=100000001),
            dict(amount=1.5),
            dict(amount="25"),
            dict(amount=True),
            dict(note="a" * 81),
            dict(label="  "),
            dict(label="а" * 49),
            dict(label="Услуга\x00"),
            dict(kind="unsupported"),
            dict(target="https://example.org"),
            dict(kind="service", target="a.b"),
            dict(owner="owner"),
        ):
            with self.subTest(change):
                self.assertEqual(
                    self.a.post(TEMPLATES, json=dict(TRANSFER, **change)).status_code,
                    422,
                )
        for target, saved in [("a.b", True), ("cell", 1), ("a" * 41, True)]:
            r = self.a.post(FAVORITE, json=dict(target=target, saved=saved))
            self.assertEqual(r.status_code, 422)
        self.assertEqual(self.prefs(self.a), EMPTY)

    def test_duplicates_and_conflicts(self):
        with ThreadPoolExecutor(2) as pool:
            left, right = pool.map(
                lambda client: self.save(client, **TRANSFER),
                (self.a, self.session("owner")),
            )
        self.assertEqual(left, right)
        self.assertEqual(len(left["templates"]), 1)
        for conflict in (
            dict(TRANSFER, label="Еда"),
            dict(TRANSFER, label=" НА   ОБЕД ", amount=1),
        ):
            self.assertEqual(self.a.post(TEMPLATES, json=conflict).status_code, 409)
        self.assertEqual(self.prefs(self.a), left)
