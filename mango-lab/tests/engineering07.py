"""Flow 0.7 integration checks. No device or external service is used."""

import os
import shutil
from playwright.sync_api import expect, sync_playwright


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = browser.new_page(viewport={"width": 1300, "height": 900})
    page.set_default_timeout(4000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto("http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/#Flow")
    click = page.click
    q = page.locator
    js = page.evaluate

    def close():
        click("#modal form button")

    click("#lampLesson")
    expect(q("#lampRun")).to_be_disabled()
    for i, action in enumerate(["Out", "In", "Run", "Press", "Save"]):
        click("#lamp" + action)
        expect(q("#lessonProgress")).to_have_attribute("value", str(i + 1))
    assert js("get('gallery')[0].p.edges") == [[1, 2, 0]]
    click("#lampOpen")
    expect(q(".brick")).to_have_count(2)
    click("#wireTable")
    q("[data-disconnect]").press("Enter")
    assert js("get('draft').p.edges") == []
    click("#wireTable")
    q("#joinPorts").press("Enter")
    assert js("get('draft').p.edges") == [[1, 2, 0]]
    shape = q("[data-wire]").get_attribute("d")
    click("#toolsFlow")
    q("#labelZoom").select_option("150")
    close()
    assert shape == q("[data-wire]").get_attribute("d")
    click('.brick[data-id="2"] b')
    click("#source")
    assert js("()=>{let e=qs('.editor textarea');return e.value.slice(e.selectionStart,e.selectionEnd)}") == "// #2 led"
    js("""()=>{
        const e=qs('.editor textarea');
        e.setSelectionRange(e.value.indexOf('P1_0'),e.value.indexOf('P1_0'));
        e.dispatchEvent(new Event('click'));
    }""")
    click("#canvas")
    expect(q(".brick.chosen")).to_have_attribute("data-id", "1")

    js("""()=>{
      const p=Graph.make("dev",["dht","timed","led"]);
      p.edges=p.edges.slice(1);
      Graph.connect(p,Graph.node(p,"button",0,330).id,2,1);
      openProject(p,"units")
    }""")
    click("#wireTable")
    q("#wireFrom").select_option("1")
    q("#wireTo").select_option("2/0")
    expect(q("#connectionStatus")).to_contain_text("°C")
    click("#joinPorts")
    click("#convertSignal")
    assert js("get('draft').p.nodes.at(-1).type") == "milliseconds"
    expect(q("#exportCpp")).to_be_enabled()

    js("""()=>{
      const p=Graph.make("dev",["dht","threshold","fresh","led"]);
      p.nodes[1].value=10;
      p.nodes[2].value=300;
      openProject(p,"fresh")
    }""")
    expect(q("#value4")).to_have_text("1")
    q("[data-drop]").check()
    expect(q("#value4")).to_have_text("0")
    q("[data-drop]").uncheck()
    expect(q("#value4")).to_have_text("1")

    js("""()=>openProject(Graph.make('dev',['button','pass','not','toggle','led']),'cycle')""")
    click("#wireTable")
    q("#wireFrom").select_option("4")
    q("#wireTo").select_option("2/0")
    click("#joinPorts")
    expect(q("[data-cycle]")).to_have_count(3)
    q("[data-cycle]").first.click()
    expect(q(".cycleWire")).to_have_count(2)
    js("""()=>openProject(Graph.make('dev',['analog','threshold','led']),'threshold')""")
    click('.brick[data-id="2"] b')
    click("#toolsFlow")
    click("#nodeLibrary")
    click("#saveTemplate")
    click("#toolsFlow")
    click("#nodeLibrary")
    click("[data-template-add]")
    js("""()=>{qs('#viewport').focusNode07(2)}""")
    js("""()=>{qs('#param').value=765;qs('#param').dispatchEvent(new Event("change"))}""")
    click("#toolsFlow")
    click("#nodeLibrary")
    click("#saveTemplate")
    assert js("get('draft').p.nodes.at(-1).value") == 500
    js("""()=>{qs('#viewport').focusNode07(4)}""")
    click("#toolsFlow")
    click("#nodeLibrary")
    click("#syncTemplate")
    assert js("get('draft').p.nodes.at(-1).value") == 765

    click("#measureFlow")
    click("#meterWh")
    expect(q("#meterStatus")).to_contain_text("5 Wh")
    q("#meterExpiry").fill("2020-01-01")
    q("#meterMethod").fill("<script>alert('test')</script>")
    click("#meterRecord")
    expect(q("#meterReading")).to_contain_text("⚠")
    q("#meterK").fill("10")
    assert js("engineeringData().experiments07[0].K") == 1
    with page.expect_download() as file:
        click("#meterPrint")
    report = file.value.path().read_text()
    assert "&lt;script&gt;" in report and "MANGO FLOW 2" in report
    click("#meterExample")
    click("#meterSpectrum")
    expect(q("#meterStatus")).to_contain_text("50.000 Hz")
    close()
    js("""()=>openProject(Graph.make(),'build')""")
    page.route("**/compile", lambda route: route.fulfill(
        status=400, json={"error":"test failure"}) if route.request.post_data_json["board"] == "s3" else
        route.fulfill(json={
            "manifest":{"code":js("Graph.compile(get('draft').p)"),"board":"dev","at":"2026-01-01"},
            "memory":{},"log":"ok","file":"Flow.bin","data":"AQID"
        }))
    click("#usb")
    click("#build")
    expect(q("#imageFile")).to_be_visible()
    click("#firmwareHistory summary")
    q('[data-queue-board="s3"]').check()
    q('[data-queue-board="nano"]').check()
    click("#runQueue")
    expect(q("#buildRows tr")).to_have_count(2)
    expect(q("#buildRows tr").first).to_contain_text("⚠")
    expect(q("#buildRows tr").last).to_contain_text("✓")
    js("""()=>{qs('#inspect label select').value='27';qs('#inspect label select').dispatchEvent(new Event('change'));}""")
    click("#firmwareHistory summary")
    expect(q("#oldImages")).to_contain_text("Устарела")

    # Duplicate USB identities must be acknowledged before bootloader access.
    assert js("""async()=>{
      const enc=new TextEncoder(),send=s=>feed.enqueue(enc.encode(s+'\\n'));
      let feed,identified=false;
      const port={getInfo:()=>({usbVendorId:1,usbProductId:2}),
        open:async()=>send('MANGO BOARD {"protocol":1,"indicator":25,"interfaces":["I2C"]}'),
        readable:new ReadableStream({start(c){feed=c}}),
        writable:new WritableStream({write(v){identified=true;send('MANGO IDENTIFIED')}}),
        close:async()=>{}};
      Object.defineProperty(navigator,'serial',{value:{getPorts:async()=>[port,port]}});
      let calls=0;
      const original=window.confirm;
      try{
        window.confirm=()=>++calls===1;
        return !(await FlowUSB.identify(port))&&identified&&calls===2;
      }finally{window.confirm=original;}
    }""")
    assert not errors, errors
    print("Flow 0.7 · lesson, keyboard wires, source map, conversion, freshness, cycles, templates, meters, queue and duplicate USB fixture OK")
    browser.close()

