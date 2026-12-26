"""Hosted checkout. Money never enters the demo ledger or the household journal."""

import base64
import hashlib
import json
import os
import re
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

import store as s

LINK_TTL = 86400
YK = "https://api.yookassa.ru/v3/payments"
TB = "https://securepay.tinkoff.ru/v2/"
HOSTS = {
    "yookassa": {"yoomoney.ru", "yookassa.ru", "checkout.yookassa.ru"},
    "tbank": {
        "securepay.tinkoff.ru",
        "securepayments.tinkoff.ru",
        "securepay.tbank.ru",
        "securepayments.tbank.ru",
        "pay.tbank.ru",
    },
}
FINAL = {"paid", "cancelled", "refunded", "partial_refund"}


class Unverified(Exception):
    pass


def ensure(valid):
    if not valid:
        raise Unverified()


def options(profile):
    if not profile["merchant"]:
        return {}
    opts = {"demo": ("demo", "", "", "")}
    if profile["example"] or (s.HOME / "OFFLINE").exists():
        return opts
    mode = os.getenv("PAYMENT_MODE", "offline")
    if mode not in ("test", "live") or (
        mode == "live" and os.getenv("ENABLE_LIVE_PAYMENTS") != "1"
    ):
        return opts
    origin = os.getenv("MANGO_ORIGIN", "")
    if not s.SECURE or not re.fullmatch(r"https://[a-zA-Z0-9][a-zA-Z0-9.-]+", origin):
        return opts
    back = origin + "/return"
    profiles = shops()
    settings = profiles.get(profile["name"], {}) if profiles else os.environ
    shop = settings.get("YOOKASSA_SHOP_ID", "")
    secret = settings.get("YOOKASSA_SECRET_KEY", "")
    if shop.isdigit() and secret.startswith(("test_" if mode == "test" else "live_")):
        opts["yookassa"] = (mode, shop, secret, back)
    shop = settings.get("TBANK_TERMINAL_KEY", "")
    secret = settings.get("TBANK_PASSWORD", "")
    if shop and secret and shop.upper().endswith("DEMO") == (mode == "test"):
        opts["tbank"] = (mode, shop, secret, back)
    return opts


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def call(url, body=None, headers=None):
    req = Request(
        url,
        data=None if body is None else json.dumps(body, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json", **(headers or {})},
    )
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(
            req, timeout=12
        ) as response:
            data = json.loads(response.read(131073))
    except (OSError, ValueError, RecursionError) as exc:
        raise Unverified() from exc
    ensure(isinstance(data, dict))
    return data


def tb(method, cfg, **fields):
    _, terminal, password, _ = cfg
    body = {"TerminalKey": terminal, **fields}
    signed = {**body, "Password": password}
    body["Token"] = hashlib.sha256(
        "".join(str(signed[k]) for k in sorted(signed)).encode()
    ).hexdigest()
    reply = call(TB + method, body)
    ensure(reply.get("Success") is True and str(reply.get("ErrorCode")) == "0")
    return reply


def basic(cfg):
    return {
        "Authorization": "Basic "
        + base64.b64encode((cfg[1] + ":" + cfg[2]).encode()).decode()
    }


def value(cents):
    return f"{cents // 100}.{cents % 100:02d}"


def validate_remote(row, reply, cfg):
    if row["gateway"] == "yookassa":
        ensure(
            reply["test"] is (cfg[0] == "test")
            and reply["metadata"]["order_id"] == row["id"]
        )
        ensure(
            reply["amount"]["currency"] == "RUB"
            and reply["amount"]["value"] == value(row["amount"])
        )
        ensure(str(reply["recipient"]["account_id"]) == cfg[1])
        remote = reply["id"]
        ensure(isinstance(remote, str) and re.fullmatch(r"[a-zA-Z0-9-]{1,64}", remote))
    else:
        ensure(
            reply["TerminalKey"] == cfg[1]
            and reply["OrderId"] == row["id"]
            and type(reply["Amount"]) is int
            and reply["Amount"] == row["amount"]
        )
        remote = str(reply["PaymentId"])
        ensure(re.fullmatch(r"[0-9]{1,30}", remote))
    if row.get("remote"):
        ensure(row["remote"] == remote)
    return remote


def checkout(row, cfg):
    gate = row["gateway"]
    if gate == "yookassa":
        obj = call(
            YK,
            {
                "amount": {"value": value(row["amount"]), "currency": "RUB"},
                "capture": True,
                "confirmation": {"type": "redirect", "return_url": cfg[3]},
                "description": row["title"],
                "metadata": {"order_id": row["id"]},
            },
            {**basic(cfg), "Idempotence-Key": row["id"]},
        )
        url = obj["confirmation"]["confirmation_url"]
    else:
        obj = tb(
            "Init",
            cfg,
            OrderId=row["id"],
            Amount=row["amount"],
            Description=row["title"],
            PayType="O",
            SuccessURL=cfg[3],
            FailURL=cfg[3],
        )
        url = obj["PaymentURL"]
    remote = validate_remote(row, obj, cfg)
    ensure(
        isinstance(url, str)
        and len(url) <= 4096
        and not re.search(r"[\s\\\x00-\x1f]", url)
    )
    parsed = urlsplit(url)
    ensure(parsed.scheme == "https" and parsed.netloc.lower() in HOSTS[gate])
    return remote, url


def reconcile(row, cfg):
    if row["gateway"] == "yookassa":
        ensure(re.fullmatch(r"[a-zA-Z0-9-]{1,64}", row["remote"]))
        reply = call(YK + "/" + row["remote"], None, basic(cfg))
        validate_remote(row, reply, cfg)
        if reply["status"] == "succeeded" and reply.get("paid") is True:
            if "refunded_amount" in reply:
                refund = reply["refunded_amount"]
                ensure(isinstance(refund, dict) and refund.get("currency") == "RUB")
                raw = refund.get("value")
                ensure(
                    isinstance(raw, str)
                    and re.fullmatch(r"(0|[1-9][0-9]{0,9})[.][0-9]{2}", raw)
                )
                cents = int(raw.replace(".", ""))
                ensure(cents <= row["amount"])
                if cents:
                    row["_refund"] = cents
                    return "refunded" if cents == row["amount"] else "partial_refund"
            return "paid"
        if reply["status"] == "canceled":
            return "cancelled"
        ensure(reply["status"] in ("pending", "waiting_for_capture"))
        return "pending"
    ensure(re.fullmatch(r"[0-9]{1,30}", row["remote"]))
    reply = tb("GetState", cfg, PaymentId=row["remote"])
    validate_remote(row, reply, cfg)
    status = reply["Status"]
    if status == "CONFIRMED":
        return "paid"
    if status in ("CANCELED", "REJECTED", "REVERSED", "DEADLINE_EXPIRED"):
        return "cancelled"
    if status == "REFUNDED":
        return "refunded"
    if status == "PARTIAL_REFUNDED":
        return "partial_refund"
    ensure(
        status
        in (
            "NEW",
            "FORM_SHOWED",
            "AUTHORIZING",
            "AUTHORIZED",
            "CONFIRMING",
            "3DS_CHECKING",
            "3DS_CHECKED",
        )
    )
    return "pending"


def shops():
    raw = os.getenv("BANK_SHOPS_JSON", "")
    if not raw:
        return {}
    try:
        shops = json.loads(raw)
        if not isinstance(shops, dict) or not shops:
            raise ValueError()
        for k, v in shops.items():
            if (
                not re.fullmatch("[a-z][a-z0-9_.-]{1,39}", k)
                or not isinstance(v, dict)
                or not all(isinstance(x, str) for x in v.values())
            ):
                raise ValueError()
        for key in ("YOOKASSA_SHOP_ID", "TBANK_TERMINAL_KEY"):
            ids = [p[key] for p in shops.values() if p.get(key)]
            if len(set(ids)) != len(ids):
                raise ValueError()
        return shops
    except (ValueError, TypeError) as exc:
        raise ValueError("Проверьте уникальность и формат настроек магазинов") from exc


def validate_environment():
    mode = os.getenv("PAYMENT_MODE", "offline")
    if mode != "offline" and (s.HOME / "OFFLINE").exists():
        raise ValueError("Восстановленная база работает только в режиме offline")
    if mode == "offline":
        return
    if mode not in ("test", "live") or (
        mode == "test" and os.getenv("ENABLE_LIVE_PAYMENTS") == "1"
    ):
        raise ValueError("Несовместимый режим платежей")
    for name, settings in (shops() or {"default": os.environ}).items():
        configured = options(dict(name=name, merchant=True, example=False))
        for gateway, fields in (
            ("yookassa", ("YOOKASSA_SHOP_ID", "YOOKASSA_SECRET_KEY")),
            ("tbank", ("TBANK_TERMINAL_KEY", "TBANK_PASSWORD")),
        ):
            if any(settings.get(f) for f in fields) and gateway not in configured:
                raise ValueError("Настройки магазина не соответствуют режиму или HTTPS")
        if len(configured) < 2:
            raise ValueError("Не настроен провайдер платежей")


def enabled(c, profile):
    if not profile:
        return {}
    cfg = options(profile)
    if not shops() and not profile["example"]:
        # A legacy credential set may belong to just one non-demo shop.
        pinned = os.getenv("BANK_SHOP_OWNER", "")
        if (pinned and pinned != profile["name"]) or (
            not pinned
            and c.execute(
                "SELECT count(*) FROM profiles WHERE merchant=1 AND example=0"
            ).fetchone()[0]
            != 1
        ):
            return {"demo": cfg["demo"]} if "demo" in cfg else {}
    return {
        k: v
        for k, v in cfg.items()
        if v[0] != "live"
        or c.execute(
            "SELECT 1 FROM approvals WHERE owner=? AND gateway=? AND shop=?",
            (profile["name"], k, v[1]),
        ).fetchone()
    }
