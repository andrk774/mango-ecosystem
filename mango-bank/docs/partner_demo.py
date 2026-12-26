"""Minimal server-to-server test client for Mango Travel or Mango Super Bot."""

import argparse
import json
import os
import re
from urllib.request import HTTPRedirectHandler, Request, build_opener, ProxyHandler
from urllib.error import HTTPError


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def main():
    parser = argparse.ArgumentParser(description="Учебный заказ Mango Bank")
    parser.add_argument("partner", choices=("travel", "bot"))
    parser.add_argument("external")
    parser.add_argument("--kopecks", type=int, help="Создать заказ вместо чтения")
    args = parser.parse_args()
    origin = os.environ["MANGO_BANK_URL"]
    token = os.environ["MANGO_" + args.partner.upper() + "_TOKEN"]
    if not re.fullmatch(
        r"https://[A-Za-z0-9][A-Za-z0-9.-]*", origin
    ) or not re.fullmatch(r"[a-zA-Z0-9][A-Za-z0-9_.-]{0,63}", args.external):
        parser.error("Проверьте HTTPS-домен и номер")
    url = origin + "/api/partner/orders"
    data = None
    if args.kopecks is None:
        url += "/" + args.external
    else:
        data = json.dumps(
            dict(
                external=args.external,
                amount=args.kopecks,
                title="Demo " + args.external,
            )
        ).encode()
    request = Request(
        url,
        data,
        {
            "X-Mango": "1",
            "Content-Type": "application/json",
            "Authorization": "Bearer " + token,
        },
    )
    try:
        with build_opener(ProxyHandler({}), NoRedirect()).open(
            request, timeout=10
        ) as result:
            response = json.load(result)
    except HTTPError as err:
        raise SystemExit(f"Запрос отклонён, HTTP {err.code}") from None
    except (OSError, ValueError):
        raise SystemExit(
            "Нет подтверждения. Прочитайте состояние по тому же номеру."
        ) from None
    if response["mode"] != "demo" or response["external"] != args.external:
        raise SystemExit("Неверный режим или номер")
    print(response["external"], response["status"], response["amount"], "коп.")


if __name__ == "__main__":
    main()
