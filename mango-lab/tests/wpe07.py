"""Same WebKit journey in WPE and GTK. Use DEBUG=pw:browser for process diagnostics."""

import os
import sys
from playwright.sync_api import sync_playwright

mode = sys.argv[1]
assert mode in ("wpe", "gtk")
last = "start"


def step(name):
    global last
    last = name
    print(mode, name, flush=True)


with sync_playwright() as pw:
    try:
        browser = pw.webkit.launch(headless=mode == "wpe", timeout=22000)
        step(browser.version)
        p = browser.new_context().new_page()
        p.set_default_timeout(15000)
        p.on("crash", lambda _: print(mode, "crash after", last, flush=True))
        p.on("pageerror", lambda e: print("JS", e, flush=True))
        step("new page")
        p.goto(
            "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/",
            wait_until="domcontentloaded",
        )
        step("domcontentloaded")
        for path, target in [
            ("Home", "#studioHome"),
            ("Flow", "#pinProject"),
            ("Library", "#keepDrone"),
            ("Settings", "#zipProfile"),
        ]:
            p.click("#tab" + path)
            p.wait_for_selector(target)
            step(path)
        second = p.context.new_page()
        second.goto("http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/#Flow")
        second.fill("#projectName", "Neighbor")
        second.close()
        step("other tab closed")
        p.click("#diagnostic")
        p.wait_for_selector("#diagnosticText")
        step("diagnostic opened")
        p.click("#modal form button")
        step("diagnostic closed")
        with p.expect_download() as result:
            p.click("#zipProfile")
        assert not result.value.failure()
        step("zip OK")
        browser.close()
    except Exception as err:
        print(mode, "failed after", last, str(err)[:700], flush=True)
        raise
