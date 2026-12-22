"""Studio dashboard and serial accessory flows against the local Studio server."""

import json
import os
import shutil
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

url = "http://127.0.0.1:" + os.environ.get("MANGO_PORT", "8790") + "/"
root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = browser.new_page(
        viewport={"width": 1366, "height": 920}, accept_downloads=True, has_touch=True
    )
    page.on("dialog", lambda d: d.accept())
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url)
    click = page.click
    q = page.locator
    click("#newProject")
    click("#newFlow")
    expect(q("#modal")).to_be_visible()
    click("#modal form button")
    click("#tabAssistant")
    click("#askFlow")
    page.fill("#task", "мигать каждые 2 секунды")
    click("#suggest")
    click("#useProposal")
    expect(q("#projectName")).to_have_value("мигать каждые 2 секунды")
    click("#tabDesign")
    with page.expect_download() as case:
        click("#exportCase")
    assert case.value.path().stat().st_size == 84 + 28 * 50
    click("#tabLibrary")
    click("#keepDrone")
    expect(q("[data-drone]")).to_have_count(1)
    click("#keepDrone")
    expect(q("[data-drone]")).to_have_count(1)
    click("#removeBuild0")
    expect(q("[data-drone]")).to_have_count(0)
    click("#keepDrone")
    print("Flow assistant, tray STL and saved drone OK")
    click("#tabSettings")
    with page.expect_download() as result:
        click("#exportProfile")
    backup = result.value.path().read_bytes()
    assert len(json.loads(backup)["lab"]["fleet"]) == 1
    before = page.evaluate("JSON.stringify(localStorage)")
    page.evaluate(
        """()=>{
        const save=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v) {
            if(k==='ml2.active') throw new DOMException('full','QuotaExceededError');
            save.call(this,k,v);
        };
        window.restoreWrites=()=>{Storage.prototype.setItem=save};
    }"""
    )
    q("#importProfile").set_input_files(
        dict(name="backup.json", mimeType="application/json", buffer=backup)
    )
    q("#applyRestore").click()
    expect(q("#restoreState")).to_contain_text("Не хватает")
    page.evaluate("restoreWrites()")
    assert json.loads(page.evaluate("JSON.stringify(localStorage)")) == json.loads(
        before
    )
    print("Quota error during import rolls the transaction back OK")
    for w in [320, 390, 768, 980, 1366]:
        page.set_viewport_size({"width": w, "height": 820})
        for k in [
            "Home",
            "Library",
            "Devices",
            "Settings",
            "Assistant",
            "Design",
            "Flow",
            "Robot",
            "Lab",
            "Retro",
            "KVM",
            "RC",
            "Quick",
            "MQTT",
        ]:
            if w <= 960:
                click("#openMenu")
            click("#tab" + k)
            page.wait_for_function("k=>current===k", arg=k)
            if page.evaluate("document.documentElement.scrollWidth>innerWidth+1"):
                errors.append(f"overflow {k} at {w}px")
            if w <= 960 and page.evaluate(
                "document.body.classList.contains('nav-open')"
            ):
                errors.append("menu remained open")
    print("Checked 14 routes at five widths", errors[:8])
    page.evaluate(
        """()=>{
        const fake=new EventTarget();
        let ports=[];
        fake.getPorts=async()=>ports;
        fake.requestPort=async()=>{ports=[{getInfo:()=>({usbVendorId:3034,usbProductId:50})}]};
        Object.defineProperty(navigator,'serial',{value:fake,configurable:true});
    }"""
    )
    click("#tabDevices")
    click("#addPort")
    expect(q("#ports")).to_contain_text("0bda")
    for name in ["MangoTelemetry", "MangoGate"]:
        with page.expect_download() as sketch:
            click("#" + name)
        code = sketch.value.path().read_text()
        assert "void setup()" in code and 'include "Frame.h"' not in code
        assert sketch.value.suggested_filename == name + ".ino"
        if os.getenv("BUILD_CHECK"):
            click("#build" + name)
            page.wait_for_function(
                "name=>!document.querySelector('#build'+name).disabled",
                arg=name,
                timeout=250000,
            )
            assert q("#save" + name).count(), q("#log" + name).inner_text()
            with page.expect_download() as binary:
                click("#save" + name)
            data = binary.value.path().read_bytes()
            assert len(data) == 4194304 and data[0x10000] == 0xE9
            if os.getenv("FIRMWARE_DIR"):
                binary.value.save_as(
                    Path(os.environ["FIRMWARE_DIR"]) / (name + "-DevKit.bin")
                )
            print(name, "compiled and downloaded", len(data))
    click('[href="#Flow/usb"]')
    expect(q("#serial")).to_be_visible()
    print("Device manager, sketches and UART route OK")
    browser.close()
    assert not errors, errors
