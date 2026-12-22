"""Run against node tools/serve.cjs. No real serial port is opened."""

import os
import shutil
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

out = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp())
out.mkdir(exist_ok=True, parents=True)
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=[
            "--enable-unsafe-swiftshader",
            "--use-angle=swiftshader",
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
        ],
    )
    page = browser.new_page(
        viewport={"width": 1320, "height": 885}, accept_downloads=True
    )
    page.set_default_timeout(5600)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("http://127.0.0.1:" + os.environ.get("MANGO_PORT", "8790") + "/#Flow")
    page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
    click = page.click
    q = page.locator

    def close():
        click("#modal form button")

    def tab(s):
        click("#tab" + s)
        expect(q("h1")).to_have_text("Mango " + s)

    page.set_viewport_size({"width": 390, "height": 880})
    page.reload()
    expect(q("#value3")).to_have_text("0")
    page.screenshot(path=out / "MobileFlow.png", full_page=True)
    page.set_viewport_size({"width": 1320, "height": 885})
    page.reload()
    click(".trial")
    expect(q("#value3")).to_have_text("1")
    click(".trial")
    expect(q("#value3")).to_have_text("0")
    click("#addBlock")
    click("[data-add=not]")
    click('[data-out="2"]')
    click('[data-in="4"]')
    click('[data-out="4"]')
    click('[data-in="3"]')
    expect(q("#value3")).to_have_text("1")
    click("#undo")
    expect(q("#value3")).to_have_text("0")
    click("#redo")
    expect(q("#value3")).to_have_text("1")
    click("#source")
    editor = q(".editor textarea")
    editor.fill(editor.input_value().replace(" = 26;", " = 27;"))
    click("#applyCode")
    click("#pins")
    expect(q(".wiring")).to_contain_text("GPIO 27")
    click("#canvas")
    brick = q('[data-id="1"]')
    bounds = brick.bounding_box()
    page.mouse.move(bounds["x"] + 35, bounds["y"] + 32)
    page.mouse.down()
    page.mouse.move(bounds["x"] + 50, bounds["y"] + 70)
    page.mouse.up()
    assert brick.bounding_box()["y"] > bounds["y"] + 20
    click("#pinProject")
    click("#gallery")
    click('[data-open="0"]')
    expect(q(".brick")).to_have_count(4)
    click("#profile")
    q("#newname").fill("Bench")
    click("#create")
    expect(q(".brick")).to_have_count(3)
    click("#locale")
    expect(q("#addBlock")).to_contain_text("Add block")
    click("#locale")
    click("#theme")
    page.screenshot(path=out / "Dark.png", full_page=True)
    click("#theme")
    click("#assist")
    q("#task").fill("мигать каждые 2 секунды")
    click("#suggest")
    click("#useProposal")
    expect(q(".brick")).to_have_count(2)
    click("#source")
    assert "2000;" in editor.input_value()
    click("#usb")
    if os.getenv("BUILD_CHECK"):
        click("#build")
        expect(q("#imageFile")).to_be_visible(timeout=245000)
        with page.expect_download() as f:
            click("#imageFile")
        assert f.value.path().stat().st_size == 4194304
    tab("Lab")
    page.screenshot(path=out / "Lab.png", full_page=True)
    expect(q("#launchFPV")).to_have_attribute("href", "#FPV")
    click("#launchFPV")
    expect(page.frame_locator("#flightFrame").locator("#fly")).to_be_enabled(
        timeout=30000
    )
    page.go_back()
    expect(q("#controllerTest")).to_be_visible()
    page.evaluate(
        """Object.defineProperty(navigator,"getGamepads",{value:()=>[{connected:true,mapping:"standard",id:"Test controller",axes:[.5,-.5,0,0],buttons:[{pressed:true}]}],configurable:true})"""
    )
    click("#controllerTest")
    expect(q("#channels")).to_contain_text("CH1 0.50")
    expect(q("#channels")).to_contain_text("B0")
    close()
    page.evaluate("delete navigator.getGamepads")
    with page.expect_download() as f:
        click("#stl")
    data = f.value.path().read_bytes()
    assert len(data) == 84 + 28 * 50
    with page.expect_download() as f:
        click("#displayCode")
    assert "drawBitmap" in f.value.path().read_text()
    if os.getenv("BUILD_CHECK"):
        (out / "Display").mkdir(exist_ok=True)
        f.value.save_as(out / "Display" / "Display.ino")
    expect(q("#hops")).to_contain_text("A → D → E")
    click("#cam")
    page.wait_for_function('document.querySelector("video").videoWidth > 0')
    click("#stopCam")
    assert page.evaluate('document.querySelector("video").srcObject===null')
    click("#widgets")
    click('[data-hide="Home"]')
    close()
    expect(q("#home")).to_be_hidden()
    tab("Robot")
    click("#world3d")
    q("#scenario").select_option("avoid")
    click("#go3d")
    page.wait_for_timeout(740)
    page.screenshot(path=out / "Robot3D.png")
    print("WebGL", q("#scene canvas").count(), flush=True)
    expect(q("#sensor")).to_contain_text("✓", timeout=11000)
    close()
    tab("Retro")
    click("#play")
    page.wait_for_timeout(360)
    click("#play")
    tab("Flow")
    tab("Retro")
    click("#resume")
    expect(q("#play")).to_have_text("Продолжить")
    click("#gridGame")
    expect(q("#maze button")).to_have_count(49)
    click("#maze button:nth-child(2)")
    expect(q("#mazeScore")).to_contain_text("1")
    close()
    tab("Lab")
    for w in [320, 390, 740, 1100]:
        page.set_viewport_size({"width": w, "height": 850})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), w
    page.context.set_offline(True)
    page.reload()
    expect(q("h1")).to_have_text("Mango Lab")
    assert not errors, errors
    print(
        "Graph UI, gallery, profiles, editor, dashboard, media mock, case, 3D, retro, offline PWA OK"
    )
    browser.close()
