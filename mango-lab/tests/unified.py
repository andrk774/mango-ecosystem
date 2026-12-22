"""Run with node tools/serve.cjs. No device, token or external network required."""

import os
import shutil
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
url = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/"
out = Path(os.getenv("SCREEN_DIR") or tempfile.mkdtemp())
errors = []

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = browser.new_page(
        viewport={"width": 1440, "height": 950}, accept_downloads=True
    )
    page.set_default_timeout(15000)
    page.on(
        "pageerror",
        lambda e: (errors.append(str(e)), print("PAGE ERROR", str(e)[:128])),
    )
    page.on("dialog", lambda d: d.accept())
    q = page.locator
    click = page.click
    expect.set_options(timeout=18000)

    def home():
        expect(q("#studioHome")).to_be_visible()

    def fpv():
        f = page.frame_locator("#flightFrame")
        expect(f.locator("#fly:enabled")).to_have_count(1)
        return f

    def leave():
        click("#leaveFlight")
        home()
        expect(q("#flightFrame")).to_have_count(0)

    raw = root / "Mango-Studio.html"
    if os.getenv("CHECK_FILE_PROTOCOL"):
        page.goto(raw.as_uri())
    else:
        # Exercise the exact HTML with no asset or API server.
        page.route(
            "https://standalone.invalid/**",
            lambda r: (
                r.fulfill(path=raw, content_type="text/html")
                if r.request.url.endswith("Mango-Studio.html")
                else r.abort()
            ),
        )
        page.goto("https://standalone.invalid/Mango-Studio.html")
    home()
    for width, height in [(1440, 950), (390, 844), (320, 740), (768, 900)]:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate(
            "document.documentElement.scrollWidth<=innerWidth+1"
        ), width
        page.screenshot(path=out / f"Studio-{width}.png", full_page=True)
    page.set_viewport_size({"width": 1366, "height": 850})
    click("#theme")
    page.screenshot(path=out / "Studio-dark.png", full_page=True)
    click("#theme")
    click("#locale")
    expect(q("html")).to_have_attribute("lang", "en")
    click("#locale")
    click("#startFlight")
    f = fpv()
    f.locator("[data-act=hangar]").click()
    f.locator('[data-model="7"]').click()
    f.locator("#apply").click()
    expect(f.locator("#machine")).to_contain_text("Octa")
    f.locator("#fly").click()
    expect(f.locator("#hud")).to_be_visible()
    f.locator("[data-act=exit]").click()
    leave()
    expect(q("#studioHome")).to_contain_text("Octa")
    print("Offline file, responsive home and embedded flight with persisted model OK")
    page.goto(url)
    home()
    page.evaluate(
        """() => {
    localStorage.setItem('fpv1.custom',JSON.stringify([{name:"Old track",map:0,points:[[0,4,20]]}]));
    localStorage.setItem('ml2.space/Studio/draft',JSON.stringify({name:"Old lamp",p:Graph.make()}));
    }"""
    )
    page.reload()
    expect(q("#studioHome")).to_contain_text("Old lamp")
    click("#tabLibrary")
    click('[data-track-id="0"]')
    f = fpv()
    expect(f.locator("#name")).to_have_text("Old track")
    f.locator("[data-act=online]").click()
    f.locator("#nick").fill("Studio")
    f.locator("#create").click()
    expect(f.locator("#go")).to_be_visible()
    leave()
    print("Library, old data and same-origin WebSocket lobby OK")
    click("#tabSettings")
    with page.expect_download() as result:
        click("#exportProfile")
    backup = result.value.path().read_bytes()
    assert b"Old lamp" in backup and b"Old track" in backup
    q("#importProfile").set_input_files(
        dict(name="bad.json", mimeType="application/json", buffer=b'{"version":1}')
    )
    expect(q("#restoreState")).not_to_be_empty()
    q("#importProfile").set_input_files(
        dict(name="test.json", mimeType="application/json", buffer=backup)
    )
    q("#applyRestore").click()
    home()
    assert page.evaluate('JSON.parse(localStorage["ml2.active"])') != "Studio"
    click("#tabFlow")
    expect(q("#projectName")).to_have_value("Old lamp")
    q("#projectName").fill("Copy")
    q("#projectName").press("Tab")
    click("#tabFPV")
    f = fpv()
    expect(f.locator("#name")).to_have_text("Old track")
    f.locator('[data-track="0"]').click()
    leave()
    assert page.evaluate('JSON.parse(localStorage["fpv1.selected"])') == 3
    assert (
        page.evaluate('JSON.parse(localStorage["ml2.space/Studio/draft"]).name')
        == "Old lamp"
    )
    print("Backup, rollback for damaged import, independent profiles OK")
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    page.context.set_offline(True)
    page.goto(url + "index.html")
    home()
    click("#startFlight")
    fpv()
    leave()
    print("Offline PWA navigation OK")
    browser.close()
    assert not errors, errors
