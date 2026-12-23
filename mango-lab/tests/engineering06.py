"""Flow UI against a local Studio build. UART and model responses are fixtures."""

import json
import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(
        viewport={"width": 1380, "height": 900}, accept_downloads=True
    )
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("http://127.0.0.1:" + os.environ.get("MANGO_PORT", "8790") + "/#Flow")
    q = page.locator
    click = page.click
    js = page.evaluate
    q("#toolsFlow").wait_for()
    js("document.querySelector('#projectName').dispatchEvent(new Event('input'))")
    dialogs = []

    def cancel(d):
        dialogs.append(d.message)
        d.dismiss()

    page.once("dialog", cancel)
    q('#inspect select[aria-label="Board"]').select_option("s3")
    assert "25 →" in dialogs[0]
    assert js("get('draft').p.board") == "dev"
    page.once("dialog", lambda d: d.accept())
    q('#inspect select[aria-label="Board"]').select_option("s3")
    assert js("get('draft').p.board") == "s3"
    click("#undo")
    q("#nodeNote").fill("A < B")
    q("#nodeNote").press("Enter")
    js("document.querySelector('#nodeNote').blur()")
    expect(q('.brick[data-id="1"] b')).to_have_text("A < B")
    click("#toolsFlow")
    q('[data-pick="2"]').check()
    click("#copyPart")
    click("#toolsFlow")
    click("#pastePart")
    assert js("get('draft').p.edges.at(-1)") == [4, 5, 0]
    click("#undo")
    click("#toolsFlow")
    with page.expect_download() as dl:
        click("#svgFlow")
    assert "A &lt; B" in dl.value.path().read_text()
    click("#alignFlow")
    click("#toolsFlow")
    with page.expect_popup() as next_screen:
        click("#projectFlow")
    projector = next_screen.value
    q("#space").hover()
    expect(projector.locator("circle#pointer")).to_have_attribute("r", "13")
    projector.close()
    click("#toolsFlow")
    q('[data-pick="1"]').check()
    q('[data-pick="2"]').check()
    q("#groupName").fill("Input")
    click("#saveGroup")
    click("#toolsFlow")
    expect(q("#modal .eng details summary")).to_have_text("Input")
    click("#modal .eng details summary")
    click("[data-fold]")
    expect(q(".foldedPart")).to_contain_text("Input")
    expect(q("#world .brick:visible")).to_have_count(1)
    click(".foldedPart")
    expect(q("#world .brick:visible")).to_have_count(3)
    click("#testFlow")
    q("#signalCsv").fill("ms,1\n0,0\n20,1\n60,1")
    click("#runSignal")
    expect(q("#signalStatus")).to_contain_text("60 ms")
    click("#saveSignal")
    click("#testFlow")
    expect(q("#signalStatus")).to_contain_text("✓")
    q("#signalCsv").fill("ms,1\n0,0\n20,0\n60,0")
    click("#runSignal")
    expect(q("#signalStatus")).to_contain_text("Δ")
    page.once("dialog", cancel)
    click("#modal form button")
    expect(q("#signalCsv")).to_have_value("ms,1\n0,0\n20,0\n60,0")
    page.once("dialog", lambda d: d.accept())
    click("#modal form button")
    click("#source")
    editor = q(".editor textarea")
    stored = editor.input_value()
    editor.fill("bad source")
    click("#applyCode")
    expect(editor).to_have_value("bad source")
    expect(editor).to_have_attribute("data-unsaved", "true")
    page.once("dialog", cancel)
    click("#pins")
    expect(editor).to_have_value("bad source")
    editor.fill(stored)
    click("#pins")
    js("document.querySelector('#run0').closest('details').open=true")
    q("#run0").fill("100")
    expect(q("#life")).to_contain_text("60,00 мА")
    q("#inputV").fill("24")
    expect(q("#vout")).to_contain_text("⚠")
    js("document.querySelector('#revisionPhoto').closest('details').open=true")
    q("#revisionPhoto").fill("V1")
    q("#boardPhoto").set_input_files(
        Path(__file__).resolve().parents[1] / "studio" / "icon-192.png"
    )
    expect(q("#revisionPhotos img")).to_have_count(1)
    click("#assist")
    js("save('weather', [['2026-01-01T00:00:00Z',25,46,1024]])")
    click("#quizFlow")
    for i, v in enumerate([25, 46, 1024, 1, 1]):
        q("[data-answer]").nth(i).fill(str(v))
    click("#gradeFlow")
    expect(q("#scoreFlow")).to_have_text("5/5")
    js("document.querySelector('#findHelp').closest('details').open=true")
    q("#findHelp").fill("ESP32")
    q("[data-chapter]").first.click()
    assert "ESP32" in q("#manualChapter").inner_text()
    for invalid in ("Влажность -5 %", "Температура 30–40 %", "Давление 80–90 кПа"):
        q("#task").fill(invalid)
        click("#suggest")
        expect(q("#advice")).to_contain_text("Уточните")
    for valid in ("Давление BME280 980–1020 гПа", "Температура DHT22 20–25 °C"):
        q("#task").fill(valid)
        click("#suggest")
        expect(q("#proposal svg")).to_have_count(2)
    q("#task").fill("Влажность 40–60 %")
    click("#suggest")
    expect(q("#proposal svg")).to_have_count(2)
    click("#useProposal")
    assert js("get('draft').p.nodes.length") == 6
    click("#assist")
    q("#task").fill("Влажность 40 °C")
    click("#suggest")
    expect(q("#advice")).to_contain_text("Уточните")
    js("document.querySelector('#cloud').closest('details').open=true")
    click("#previewCloud")
    body = json.loads(q("#cloudPreview").inner_text())
    assert body["contents"][0]["parts"] == [{"text": "Влажность 40 °C"}]
    q("#cloudGraph").check()
    expect(q("#cloud")).to_be_disabled()
    click("#previewCloud")
    expect(q("#cloudPreview")).to_contain_text("humidity")
    page.route(
        "**/assistant", lambda r: r.fulfill(json={"advice": "fixture", "tokens": 123})
    )
    q("#dailyLimit").fill("1")
    click("#cloud")
    expect(q("#dailyStats")).to_contain_text("123 tokens")
    click("#previewCloud")
    click("#cloud")
    expect(q("#advice")).to_contain_text("Лимит")
    click("#modal form button")
    click("#usb")
    q("#reportVersion").check()
    assert js("Graph.compile(get('draft').p).includes(Graph.programId(get('draft').p))")
    js(
        """()=>{
       const port={getInfo:()=>({usbVendorId:1,usbProductId:2}),
         open:async({baudRate})=>window.opened=baudRate,close:async()=>window.closedPort=true,
         readable:new ReadableStream({start(c){window.feedUART=t=>c.enqueue(new TextEncoder().encode(t))}})};
       Object.defineProperty(navigator,'serial',{value:{requestPort:async()=>port}});
       const release=claimStudioPort(port);
       let blocked=false;try{claimStudioPort(port)}catch{blocked=true}
       release();if(!blocked)throw Error('Port was not locked');
    }"""
    )
    js("document.querySelector('#baud').closest('details').open=true")
    q("#serialLabel").fill("Left")
    q("#baud").select_option("9600")
    click("#serial")
    page.wait_for_function("window.opened===9600")
    page.wait_for_function("engineeringData().baud['dev:1:2/Left']===9600")
    js(r"feedUART('MANGO FLOW 2 dev stale build\n')")
    expect(q("#uartInfo")).to_contain_text("⚠")
    js(r"feedUART(Graph.programId(get('draft').p)+' build\nv=9\nv=8\n')")
    expect(q("#uartInfo")).to_contain_text("✓")
    q("#uartFilter").fill("v=9")
    expect(q("#log")).to_have_text("v=9")
    js(r"""feedUART('MANGO SETTINGS {"mode":2}\n')""")
    click("#settingsCopy")
    expect(q("#settingsPreview")).to_contain_text("mode")
    click("#modal form button")
    click("#serial")
    page.wait_for_function("window.closedPort")
    js(
        """async()=>{
        LabKit.Transport.prototype.disconnect=async()=>{};
        LabKit.ESPLoader.prototype.main=async function(){this.chip={CHIP_NAME:"ESP32"}};
        LabKit.ESPLoader.prototype.detectFlashSize=async()=>"1MB";
        LabKit.ESPLoader.prototype.writeFlash=async()=>window.didFlash=true;
        try{await flash("dev",new Uint8Array(2**21),()=>{})}catch{}
        if(!engineeringData().flashes[0].result.includes("1MB") || window.didFlash)throw Error("Expected capacity rejection");
    }"""
    )
    click("#canvas")
    for w in (320, 390, 768, 1320):
        page.set_viewport_size({"width": w, "height": 850})
        assert js("document.documentElement.scrollWidth<=innerWidth"), w
    assert not errors, errors
    print("Flow editor, tests, wiring, assistant privacy, quota and mocked UART OK")
    browser.close()
