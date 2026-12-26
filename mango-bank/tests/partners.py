"""Exercise the two actual adapters and a TLS Mango Bank on loopback, with ephemeral data."""

import json
import search_proxy
import os
import secrets
import socket
import ssl
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TRAVEL, BOT = [Path(x).resolve() for x in sys.argv[1:]]
with tempfile.TemporaryDirectory() as directory:
    cert = directory + "/localhost.crt"
    key = directory + "/localhost.key"
    subprocess.run(
        [
            "openssl",
            "req",
            "-newkey",
            "rsa:2048",
            "-x509",
            "-nodes",
            "-days",
            "1",
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
            "-keyout",
            key,
            "-out",
            cert,
        ],
        check=True,
        stderr=subprocess.DEVNULL,
    )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"https://127.0.0.1:{port}"
    tokens = {n: secrets.token_hex(24) for n in ("travel", "bot")}
    base = dict(
        PATH=os.environ["PATH"], PYTHONDONTWRITEBYTECODE="1", MANGO_BANK_URL=url
    )
    server = dict(
        base,
        BANK_HOME=directory,
        BANK_HTTPS="1",
        PAYMENT_MODE="offline",
        BANK_PARTNERS_JSON=json.dumps(
            [dict(owner="alex", partner=n, token=token) for n, token in tokens.items()]
        ),
    )
    users = dict(
        x.split()
        for x in subprocess.check_output(
            [sys.executable, "manage.py", "demo"], env=server, cwd=ROOT, text=True
        ).splitlines()
    )
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "main:app",
            "--port",
            str(port),
            "--no-access-log",
            "--ssl-keyfile",
            key,
            "--ssl-certfile",
            cert,
        ],
        env=server,
        cwd=ROOT,
    )
    try:
        web = urllib.request.build_opener(
            urllib.request.HTTPSHandler(
                context=ssl.create_default_context(cafile=cert)
            ),
            urllib.request.HTTPCookieProcessor(),
            urllib.request.ProxyHandler({}),
        )

        def call(path, **args):
            req = urllib.request.Request(
                url + path,
                json.dumps(args).encode() if args else None,
                headers={"Content-Type": "application/json", "X-Mango": "1"},
            )
            with web.open(req, timeout=4) as resp:
                return json.load(resp)

        for _ in range(100):
            try:
                if call("/health")["status"] == "ok":
                    break
            except OSError:
                time.sleep(0.1)
        call("/api/login", name="alex", password=users["alex"])
        search_proxy.verify(web, url)
        travel_env = dict(
            base,
            TRAVEL_DEMO="1",
            TRAVEL_PAYMENT_BACKEND="mango-demo",
            MANGO_TRAVEL_TOKEN=tokens["travel"],
            SSL_CERT_FILE=cert,
        )
        travel = """
import integrations as ext,sys
order=dict(pay_key='travel-'+'5'*32,total=1000,payment=sys.argv[1] or None)
bill=ext.payment(order)
assert bill[2]==sys.argv[2]
print(bill[0])
"""

        def book(pid, status):
            return subprocess.check_output(
                [sys.executable, "-c", travel, pid, status],
                text=True,
                cwd=TRAVEL,
                env=travel_env,
            ).strip()

        bid = book("", "pending")
        assert book("", "pending") == bid
        call("/api/bills/" + bid + "/simulate", result="paid")
        assert book(bid, "succeeded") == bid
        node = """
import {openOrders} from './src/orders.mjs';
import assert from 'node:assert/strict';
const app=openOrders(':memory:',['tg:99'],'off',{workers:'42',channels:{tg:true},paymentEnv:process.env});
try {
 const cfg=app.modules.current();
 const product={id:1,name:'Выезд',price:400};
 cfg.tg.catalog=true;cfg.products=[product];app.modules.save(0,cfg);
 const {id}=app.shop('tg:11',{action:'create',nonce:'a'.repeat(32),contact:'В этом чате',comment:'Нужен выезд',lines:[{qty:1,...product}]});
 const proposal={id,total:6500,deposit:2000};
 const rev=await app.shop('tg:99',{action:'pay_offer',revision:0,...proposal});
 await app.shop('tg:11',{action:'pay_decision',...proposal,...rev,accepted:true});
 const bill={action:'pay_start',id,method:'mango',part:'deposit',amount:2000,accepted:true,...rev};
 assert.equal((await app.shop('tg:11',bill)).state,'pending');
 assert.equal((await app.shop('tg:11',{id,action:'pay_check'})).state,'pending');
}finally{app.close()}
"""
        subprocess.run(
            ["node", "--input-type=module", "-e", node],
            cwd=BOT / "orders",
            env=dict(
                base,
                NODE_EXTRA_CA_CERTS=cert,
                ORDER_PHYSICAL_IDS="1",
                PAYMENT_SUPPORT="@test",
                ORDER_PAYMENT_BACKEND="mango-demo",
                MANGO_BOT_TOKEN=tokens["bot"],
            ),
            check=True,
            timeout=25,
        )
        bills = call("/api/state")["bills"]
        assert sorted((r["mode"], r["amount"], r["status"]) for r in bills) == [
            ("demo", 100000, "paid"),
            ("demo", 200000, "pending"),
        ]
        print(
            "PASS HTTPS loopback · Travel 1000 RUB paid once, Bot 6500 RUB → deposit 2000 RUB"
        )
    finally:
        proc.terminate()
        proc.wait(10)
