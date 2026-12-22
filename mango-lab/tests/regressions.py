"""Exercise the built, self-contained pages in Chromium. No HTTP server needed."""

import base64
import json
import shutil
import struct
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
errors = []


def check(ok, label):
    print("OK" if ok else "FAIL", label, flush=True)
    if not ok:
        errors.append(label)


def load(browser, name, data):
    page = browser.new_page(
        viewport={"width": 980, "height": 780}, accept_downloads=True
    )
    page.set_default_timeout(10000)
    page.on("pageerror", lambda e: errors.append(str(e)))
    url = "http://127.0.0.1:18792/"
    page.route(
        url + "**",
        lambda route: (
            route.fulfill(
                path=root / ("Mango-" + name + ".html"), content_type="text/html"
            )
            if route.request.url == url
            else route.fulfill(status=404)
        ),
    )
    page.add_init_script(
        "for (const [k,v] of Object.entries("
        + json.dumps(data)
        + ")) localStorage.setItem(k,JSON.stringify(v));"
    )
    page.goto(url)
    return page


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    graph = {
        "version": 2,
        "board": "dev",
        "nodes": [
            dict(id=1, x=0, y=0, type="dht", pins=[25], value=0),
            dict(id=2, x=200, y=0, type="debug", pins=[], value=0),
        ],
        "edges": [[1, 2, 0]],
    }
    lab = load(browser, "Lab", {"ml2.space/Studio/draft": {"name": "T", "p": graph}})
    lab.wait_for_selector("#value1")
    check(
        lab.input_value("[data-level]") == lab.inner_text("#value1") == "22",
        "sensor slider matches the DHT22 simulation on first paint",
    )
    lab.evaluate(
        """() => {
        const save = Storage.prototype.setItem;
        Storage.prototype.setItem = function(key, value) {
            if (key.endsWith("/gallery")) throw new DOMException("full", "QuotaExceededError");
            save.call(this, key, value);
        };
    }"""
    )
    lab.click("#pinProject")
    check(
        "Хранение недоступно" in lab.inner_text("#toast"),
        "gallery quota failure does not claim a saved copy",
    )
    lab.close()

    direct = dict(
        graph,
        nodes=[
            dict(id=1, x=0, y=0, type="button", pins=[25], value=0),
            dict(id=2, x=200, y=0, type="led", pins=[26], value=0),
        ],
    )
    lab = load(
        browser, "Lab", {"ml2.space/Studio/draft": {"name": "hold", "p": direct}}
    )
    button = lab.locator('[data-test="1"]')
    button.hover()
    lab.mouse.down()
    check(
        lab.inner_text("#value2") == "1", "holding a Flow button powers a direct output"
    )
    lab.mouse.move(4, 4)
    lab.mouse.up()
    check(
        lab.inner_text("#value2") == "0",
        "releasing outside the button resets its output",
    )
    button.focus()
    lab.keyboard.down("Space")
    check(lab.inner_text("#value2") == "1", "Space holds the simulated input")
    lab.keyboard.up("Space")
    check(lab.inner_text("#value2") == "0", "key release resets the input")
    lab.close()

    together = dict(
        direct,
        nodes=direct["nodes"]
        + [
            dict(id=3, x=120, y=0, type="both", pins=[], value=0),
            dict(id=4, x=0, y=180, type="touch", pins=[], value=0),
        ],
        edges=[[1, 3, 0], [4, 3, 1], [3, 2, 0]],
    )
    lab = load(
        browser, "Lab", {"ml2.space/Studio/draft": {"name": "AND", "p": together}}
    )
    cdp = lab.context.new_cdp_session(lab)
    cdp.send(
        "Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 2}
    )
    inputs = lab.locator("[data-test]")
    inputs.last.scroll_into_view_if_needed()
    fingers = []
    for n in range(2):
        bounds = inputs.nth(n).bounding_box()
        fingers.append(
            dict(
                id=n + 1,
                x=bounds["x"] + bounds["width"] / 2,
                y=bounds["y"] + bounds["height"] / 2,
            )
        )
        cdp.send(
            "Input.dispatchTouchEvent", dict(type="touchStart", touchPoints=fingers)
        )
        check(
            lab.inner_text("#value2") == str(n),
            f"AND output for {n+1} simultaneous touches",
        )
    cdp.send("Input.dispatchTouchEvent", dict(type="touchCancel", touchPoints=[]))
    check(
        all(lab.inner_text(f"#value{i}") == "0" for i in range(1, 5)),
        "cancel releases both inputs and AND output",
    )
    lab.close()

    saved = {"name": "Saved", "p": graph}
    lab = load(
        browser,
        "Lab",
        {
            "ml2.space/Studio/draft": {"name": "Broken", "p": {}},
            "ml2.space/Studio/previous": saved,
            "ml2.space/Studio/gallery": [None, saved],
        },
    )
    check(
        lab.locator("#value1").count() == 1
        and lab.input_value("#projectName") == "Saved",
        "restore previous Flow project after damaged draft",
    )
    if lab.locator("#gallery").count():
        lab.click("#gallery")
        check(
            lab.locator("[data-open]").count() > 0,
            "a damaged gallery item does not block other projects",
        )
    lab.close()

    damaged = load(
        browser,
        "FPV",
        {
            "fpv1.controls": {
                "mode": "bad",
                "expo": 190,
                "sensitivity": 75,
                "channels": None,
                "profiles": None,
                "wind": 500,
            },
            "fpv1.laps": [-5, 5.2, "bad", 1e6, 8],
            "fpv1.school": {"0": "bad", "1": 12.5},
            "fpv1.model": {"name": "Scout", "charge": 0},
        },
    )
    damaged.wait_for_selector("#fly:enabled")
    click = damaged.click
    click('[data-act="settings"]')
    check(
        damaged.input_value("#mode") == "assist"
        and damaged.input_value("#sensitivity") == "75"
        and damaged.input_value("#expo") == "0"
        and damaged.input_value("#wind") == "0",
        "repair only invalid control settings",
    )
    click("#dismiss")
    click('[data-act="school"]')
    check(
        "Следующая тренировка — Зависание" in damaged.inner_text("#sheet")
        and "0:12.50" in damaged.inner_text("#sheet"),
        "keep valid lesson times only",
    )
    click("#dismiss")
    click('[data-act="tools"]')
    click('[data-act="timing"]')
    check(
        damaged.locator("#results .line").count() == 2
        and "0:05.20" in damaged.inner_text("#results"),
        "discard broken ESP32 lap data before ranking and export",
    )
    click("#dismiss")
    click("#fly")
    damaged.wait_for_selector("#sheet[open]")
    check(
        damaged.locator('#sheet [data-act="hangar"]').count() == 1
        and damaged.evaluate("!localStorage.getItem('fpv1.records')"),
        "empty battery offers service without creating a failed flight",
    )
    if damaged.locator('#sheet [data-act="hangar"]').count():
        click('#sheet [data-act="hangar"]')
        click('[data-garage="battery"]')
        click("#charge")
        click("#apply")
        click("#fly")
        damaged.wait_for_selector("#telemetry span")
        check(damaged.is_visible("#hud"), "launch succeeds after charging")
    damaged.close()

    course = {"name": "Test", "map": 0, "points": []}
    replay = dict(
        course=course,
        config={"name": "Scout"},
        task="free",
        time=15,
        mode="assist",
        splits=[],
        win=True,
        frames=[[t, 0, 3.5, 35 - t, 0, 0, 0, 1, 1, 1, 0] for t in [0, 15]],
    )
    race = dict(
        replay,
        course=dict(course, points=[[0, 3.5, 20]]),
        task=None,
        splits=[14],
        frames=[replay["frames"][0], [15, 0, 3.5, 10, 0, 0, 0, 1, 1, 1, 1]],
    )
    page = load(browser, "FPV", {"fpv1.records": [replay, race]})
    page.wait_for_selector("#fly:enabled")
    click = page.click
    click('[data-act="journal"]')
    click('[data-record="0"]')
    page.wait_for_selector("#telemetry span")
    check(
        "Финиш" not in page.inner_text("#objective"),
        "replay does not announce a premature finish",
    )
    page.evaluate(
        """() => {
        const start = MediaRecorder.prototype.start;
        MediaRecorder.prototype.start = function(...args) {
            this.addEventListener('dataavailable', e => { if (e.data.size) window.hasFrames=true; });
            start.apply(this,args);
        };
        const seek = document.querySelector('#seek');
        seek.value=7;
        seek.dispatchEvent(new Event('input'));
        document.querySelector('#movie').click()
    }"""
    )
    page.wait_for_function("parseFloat(document.querySelector('#seek').value)!==7")
    check(float(page.input_value("#seek")) >= 7, "WebM starts at the selected position")
    page.wait_for_function("window.hasFrames", timeout=20000)
    with page.expect_download(timeout=20000) as recording:
        click('[data-act="replayPause"]')
    check(recording.value.path().stat().st_size > 0, "pause saves a nonempty WebM")
    check(page.inner_text("#movie") == "WebM", "pausing the replay stops recording")
    page.evaluate(
        """()=>{
        const capture = HTMLCanvasElement.prototype.captureStream;
        HTMLCanvasElement.prototype.captureStream = function(...args) {
            window.failedStream = capture.apply(this,args);
            return window.failedStream;
        };
        MediaRecorder.prototype.start = () => {throw new Error("encoder unavailable")};
    }"""
    )
    click("#movie")
    check(
        page.evaluate("failedStream.getTracks().every(t => t.readyState === 'ended')"),
        "release the capture stream when starting the encoder fails",
    )
    click('[data-act="exit"]')

    click('[data-act="journal"]')
    click('[data-record="1"]')
    page.wait_for_selector("#telemetry span")
    page.eval_on_selector(
        "#seek", "el=>{el.value=15;el.dispatchEvent(new Event('input'))}"
    )
    page.wait_for_function("document.querySelector('#objective').textContent==='Финиш'")
    check(page.is_hidden("#target"), "the final gate does not point back to the start")
    click('[data-act="exit"]')
    click("#edit")
    click("#world")
    page.select_option("#brush", "bridge")
    page.locator("#builder").click()
    check(page.input_value("#level") == "5", "bridge shows the actual clearance")
    page.eval_on_selector(
        "#level",
        """el => {
        el.value=9;
        el.dispatchEvent(new Event('input'));
        el.dispatchEvent(new Event('change'));
    }""",
    )
    click("#undo")
    coords = struct.pack("<9f", 0, 0, 0, 1, 0, 0, 0, 0, 0.5)
    doc = {
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "accessors": [
            {"bufferView": 0, "count": 3, "componentType": 5126, "type": "VEC3"}
        ],
        "buffers": [
            {
                "uri": "data:application/octet-stream;base64,"
                + base64.b64encode(coords).decode()
            }
        ],
        "bufferViews": [{"buffer": 0, "byteLength": len(coords)}],
    }
    page.set_input_files(
        "#asset",
        {
            "name": "tri.gltf",
            "mimeType": "model/gltf+json",
            "buffer": json.dumps(doc).encode(),
        },
    )
    page.wait_for_function(
        "document.querySelector('#hint').textContent.includes('Импортировано')"
    )
    click("#turn")
    click("#back")
    with page.expect_download() as download:
        click("#export")
    draft = json.loads(download.value.path().read_text())
    check(
        bool(draft["objects"]) and draft["objects"][0][6] == 5,
        "undo restores height instead of deleting the bridge",
    )
    mesh = draft["objects"][-1]
    check(
        mesh[3:5] == [4, 8] and mesh[7][:3] == [-0.5, 0, 0.5],
        "turn rotates vertices and bounds",
    )
    page.fill("#trackName", "Не терять")
    page.evaluate(
        """() => {
        const save=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
          if (k==='fpv1.custom') throw new DOMException('full','QuotaExceededError');
          save.call(this,k,v)
        };
        window.restore = ()=>{Storage.prototype.setItem=save}
    }"""
    )
    click("#save")
    check(
        page.is_visible("#trackName")
        and page.input_value("#trackName") == "Не терять"
        and page.locator("[data-track]").count() == 3,
        "full storage keeps the draft, no phantom track",
    )
    page.evaluate("restore()")
    if page.is_visible("#trackName"):
        click("#save")
        check(
            page.locator("[data-track]").count() == 4, "retry creates one saved track"
        )
        click("#edit")
        large = dict(
            race["course"],
            name="Large",
            objects=[["mesh", 30, 20, 8, 8, 8, 0, [-0.3214] * 36000]],
        )
        page.set_input_files(
            "#file",
            {
                "name": "large.json",
                "mimeType": "application/json",
                "buffer": json.dumps(large, indent=2).encode(),
            },
        )
        page.wait_for_function(
            "document.querySelector('#trackName').value==='Large'||document.querySelector('#error').textContent.length>0"
        )
        check(
            page.input_value("#trackName") == "Large",
            "import a full-sized track exported by 0.4.0",
        )
        if page.input_value("#trackName") == "Large":
            with page.expect_download() as export:
                click("#export")
            check(
                json.loads(export.value.path().read_text()) == large,
                "JSON export preserves all 36000 coordinates",
            )
        click("#clear")
        page.fill("#trackName", "")
        click("#world")
        page.select_option("#brush", "bridge")
        page.locator("#builder").click()
        click("#checkPath")
        check(bool(page.inner_text("#hint")), "incomplete track cannot pass validation")
        click("#back")
        check(
            page.is_visible("#trackName"),
            "return to the 2D editor with an unfinished draft",
        )
        if page.is_visible("#trackName"):
            click("#save")
            check(bool(page.inner_text("#error")), "incomplete draft cannot be saved")
            page.fill("#trackName", "Черновик")
            # The first candidate hits the bridge at gate 3. The next clears it.
            page.evaluate(
                """() => {
                const random = Math.random;
                let n = 0;
                Math.random = () => n++ < 13 ? 0.3 : 0.75;
                try { document.querySelector('#random').click(); }
                finally { Math.random = random; }
            }"""
            )
            click("#world")
            click("#checkPath")
            check(
                "свободны" in page.inner_text("#hint"),
                "generated gates avoid the existing bridge",
            )
            page.evaluate(
                """() => {
                const random = Math.random;
                Math.random = () => 0.3;
                try { document.querySelector('#rollMap').click(); }
                finally { Math.random = random; }
            }"""
            )
            check(
                "Не удалось" in page.inner_text("#hint"),
                "3D editor reports blocked candidates",
            )
            click("#checkPath")
            check(
                "свободны" in page.inner_text("#hint"),
                "failed generation preserves the draft",
            )
            page.keyboard.press("Escape")
            check(page.is_visible("#trackName"), "Escape returns from 3D to the draft")
            if page.is_visible("#trackName"):
                with page.expect_download() as export:
                    click("#export")
                draft = json.loads(export.value.path().read_text())
                check(
                    draft["name"] == "Черновик" and draft["objects"][0][0] == "bridge",
                    "name and bridge survive a round trip through both editors",
                )
    page.close()
    browser.close()
assert not errors, errors
