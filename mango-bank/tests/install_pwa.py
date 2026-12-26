"""Linux Chromium, throwaway user data and desktop integration under a temporary HOME."""

import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as tmp:
    env = dict(
        PATH=os.environ["PATH"],
        HOME=tmp,
        BANK_HOME=tmp + "/demo",
        PAYMENT_MODE="offline",
        XDG_CONFIG_HOME=tmp + "/config",
        XDG_DATA_HOME=tmp + "/data",
        XDG_CACHE_HOME=tmp + "/cache",
    )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}/"
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "main:app",
            "--port",
            str(port),
            "--no-access-log",
        ],
        cwd=Path(__file__).resolve().parents[1],
        env=env,
    )
    try:
        for _ in range(80):
            try:
                with urllib.request.urlopen(base + "health", timeout=1) as r:
                    if r.status == 200:
                        break
            except OSError:
                time.sleep(0.1)
        with sync_playwright() as pw:
            ctx = pw.chromium.launch_persistent_context(
                tmp + "/browser",
                executable_path=os.getenv("BANK_CHROMIUM", "/usr/bin/chromium"),
                env=env,
                no_viewport=True,
                args=["--disable-dev-shm-usage"],
            )
            try:
                page = ctx.pages[0]
                page.goto(base)
                page.wait_for_selector("#signin")
                page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
                dev = ctx.new_cdp_session(page)
                assert (
                    dev.send("Page.getInstallabilityErrors")["installabilityErrors"]
                    == []
                )
                dev.send(
                    "PWA.install", {"manifestId": base, "installUrlOrBundleUrl": base}
                )
                dev.send(
                    "PWA.changeAppUserSettings",
                    {"manifestId": base, "displayMode": "standalone"},
                )
                with ctx.expect_page(timeout=10000) as opened:
                    dev.send("PWA.launch", {"manifestId": base})
                app = opened.value
                app.wait_for_selector("#signin", timeout=10000)
                assert (
                    dev.send("Browser.getWindowForTarget")["windowId"]
                    != ctx.new_cdp_session(app).send("Browser.getWindowForTarget")[
                        "windowId"
                    ]
                )
                assert app.evaluate("matchMedia('(display-mode: standalone)').matches")
                print("PASS installed and launched Mango Bank standalone in Chromium")
            finally:
                ctx.close()
    finally:
        proc.terminate()
        proc.wait(10)
