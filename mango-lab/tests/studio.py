import json
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
screens = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
screens.mkdir(exist_ok=True, parents=True)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=shutil.which("chromium"), headless=True)
    page = b.new_page(viewport={"width": 1366, "height": 840}, accept_downloads=True)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.set_default_timeout(3200)
    page.set_content((root / "Mango-Lab.html").read_text())
    print(errors)
    page.screenshot(path=screens / "Flow.png", full_page=True)
    assert not errors, errors
    q = page.locator

    def tab(name):
        page.click("#tab" + name)
        expect(q("h1")).to_have_text("Mango " + name)

    for w in (1366, 390, 320, 768, 980):
        page.set_viewport_size({"width": w, "height": 820})
        for name in ["Retro", "Robot", "RC", "KVM", "MQTT", "Flow"]:
            tab(name)
            if w == 1366 and name in ["Retro", "Robot"]:
                if name == "Retro":
                    page.click("#play")
                    page.wait_for_timeout(1030)
                page.screenshot(path=screens / (name + ".png"), full_page=True)
            if w == 390 and name == "Flow":
                page.screenshot(path=screens / "Mobile.png", full_page=True)
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), (
                name,
                w,
            )
    page.set_viewport_size({"width": 1280, "height": 820})
    tab("Quick")
    page.click(".test")
    expect(q(".lamp")).to_have_text("Горит")
    page.select_option("[data-key=op]", "toggle")
    page.click(".test")
    page.click(".test")
    expect(q(".lamp")).to_have_text("Горит")
    page.select_option("[data-key=output]", "25")
    assert q("#compile").is_disabled()
    page.select_option("[data-key=output]", "26")
    page.click("#add")
    expect(q(".flow")).to_have_count(2)
    page.click('[data-delete="1"]')
    page.click("#code")
    assert "latch" in q("pre").inner_text()
    for key in ("save", "compile"):
        with page.expect_download() as event:
            page.click("#" + key)
        path = event.value.path()
        if key == "save":
            assert json.loads(path.read_text())["version"] == 1
        else:
            assert "digitalWrite(26" in path.read_text()
    page.click("#scheme")
    page.once("dialog", lambda d: d.accept())
    page.select_option(".tools select", "s3")
    page.select_option("[data-key=source]", "analog")
    page.locator("[type=range]").fill("3000")
    expect(q(".lamp")).to_have_text("Горит")
    page.click("#guide")
    page.click("#modal button")
    tab("Retro")
    page.click("#play")
    page.keyboard.press("Space")
    expect(q("#play")).to_have_text("Продолжить")
    tab("Robot")
    page.click("#clear")
    page.click("button[data-action=F]")
    page.click("#run")
    expect(q("#progress")).to_contain_text("1 из 1")
    tab("MQTT")
    page.click("#win")
    expect(q("#start")).to_contain_text(".exe")
    assert not errors, errors
    print("Studio OK · 6 views at 5 widths, exports, pin conflict, simulator, controls")
    b.close()
