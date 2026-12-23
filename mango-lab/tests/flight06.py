"""Browser scenarios. Run against the built FPV server with FPV_PORT set."""

import json
import os
import shutil
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    )
    p = browser.new_page(viewport={"width": 840, "height": 610})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.add_init_script(
        """
        window.mock={id:"Test HID",connected:true,axes:[0,0,0,0]};
        Object.defineProperty(navigator,"getGamepads",{value:()=>[mock]});
    """
    )
    p.goto("http://127.0.0.1:" + os.getenv("FPV_PORT", "8791") + "/")
    p.wait_for_selector("#fly:enabled")
    click = p.click
    click("[data-act=settings]")
    p.check("#padOn")
    p.check("#grid")
    p.evaluate("mock.axes[1]=.12")
    expect(p.locator("#drift")).to_contain_text("дрейф", timeout=15000)
    p.fill("#dead", "15")
    expect(p.locator("#ch1")).to_have_text("0%")
    click("#save")
    caption = p.evaluate(
        """async () => {
        window.studioHost={a11y:{captions:true},get:(k,v)=>v}
        document.querySelector("#fly").click()
        await Promise.resolve()
        window.studioHost=undefined
        return document.querySelector(".fpvCaptions").textContent
    }"""
    )
    assert "Начало полёта" in caption
    expect(p.locator("#gridOverlay")).to_be_visible(timeout=15000)
    p.evaluate("mock.connected=false;dispatchEvent(new Event('gamepaddisconnected'))")
    expect(p.locator("#lostReason")).to_contain_text("Test HID")
    click("[data-act=resume]")
    expect(p.locator("#neutralState")).to_contain_text("Подключите")
    p.evaluate("mock.connected=true;mock.axes[1]=1")
    click("[data-act=resume]")
    expect(p.locator("#neutralState")).to_contain_text("нейтраль")
    p.evaluate("mock.axes[1]=0")
    click("[data-act=resume]")
    click("#hud [data-act=exit]")
    print("HID drift, disconnect and neutral check OK", flush=True)
    click("[data-act=hangar]")
    click("details:has(#stock) summary")
    p.fill("#buildName", "Build A")
    click("#stock")
    expect(p.locator("#stockList")).to_contain_text("Build A")
    click("details:has(#trial) summary")
    click("#trial")
    expect(p.locator("#trialOutput")).to_contain_text("ISA")
    click("[data-garage=drive]")
    click("details:has(#curveFile) summary")
    p.set_input_files(
        "#curveFile",
        {
            "name": "curve.json",
            "mimeType": "application/json",
            "buffer": json.dumps(
                {"unit": "N", "source": "A", "points": [[0, 0], [50, 0.8], [100, 3]]}
            ).encode(),
        },
    )
    expect(p.locator("#curveState")).to_contain_text("точек 3")
    click("#apply")
    print("Build catalog, thrust import and comparison OK", flush=True)
    click("#edit")
    p.fill("#trackName", "Автосохранение")
    p.select_option("#gateType", "2")
    click("#world")
    p.select_option("#brush", "pine")
    p.locator("#builder").click(position={"x": 145, "y": 115})
    p.once("dialog", lambda d: d.accept())
    p.reload()
    p.wait_for_selector("#fly:enabled")
    click("#edit")
    click("#restoreMap")
    expect(p.locator("#trackName")).to_have_value("Автосохранение")
    expect(p.locator("#gateType")).to_have_value("2")
    click("#clear")
    click("#random")
    with p.expect_download() as file:
        click("#paper")
    assert file.value.path().read_text().startswith("<svg")
    click("#save")
    print("3D draft survives reload. Printable plan OK", flush=True)
    click("#fly")
    p.keyboard.down("KeyS")
    p.wait_for_selector("#mistake", timeout=60000)
    p.keyboard.up("KeyS")
    click("#mistake")
    click("#analyse")
    p.fill("#tagTitle", "Повторить")
    click("#bookmark")
    expect(p.locator("#tags")).to_contain_text("Повторить")
    with p.expect_download() as file:
        click("#csv")
    assert "rotor_1_N" in file.value.path().read_text()
    click("#reviewBack")
    click("#hud [data-act=exit]")
    assert not errors, errors
    print("Error replay, annotation and telemetry OK", flush=True)
    browser.close()
