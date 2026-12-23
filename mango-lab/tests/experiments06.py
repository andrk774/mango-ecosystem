"""Standalone Studio scenarios. No real browser device APIs are used."""

import json
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]


def attachment(name, s):
    return dict(name=name, mimeType="text/plain", buffer=s.encode())


with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    p = browser.new_page(viewport={"width": 1300, "height": 900})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.set_default_timeout(15000)
    expect.set_options(timeout=15000)
    url = "https://standalone.invalid/Mango-Studio.html"
    p.route(
        "https://standalone.invalid/**",
        lambda r: (
            r.fulfill(path=root / "Mango-Studio.html", content_type="text/html")
            if r.request.url == url
            else r.abort()
        ),
    )
    p.goto(url)
    click, q, run = p.click, p.locator, p.evaluate
    close = lambda: click("#modal form button")
    click("#tabLab")
    for k, v in (("temp", 31.2), ("rh", 50.5), ("hp", 1012)):
        p.fill("#" + k, str(v))
    click("#measure")
    expect(q("#last")).to_contain_text("31,2")
    expect(q("#alarm06")).to_contain_text("Перегрев")
    for n, alarm in ((29, True), (28, False)):
        p.fill("#temp", str(n))
        click("#measure")
        assert ("Перегрев" in q("#alarm06").text_content()) == alarm
    run("""document.querySelectorAll(".experiment details").forEach(d=>d.open=true)""")
    q("#csv06").set_input_files(
        attachment(
            "data.csv",
            "UTC,C,RH,hPa,source,event,channel\n2024-02-10T03:00:00+03:00,18,44,1013,instrument,Start,A\n2024-02-11T03:00:00Z,23,39,1013,instrument,Start,B",
        )
    )
    expect(q("#stats06")).to_contain_text("n=5")
    p.fill("#sync06", "Start")
    expect(q("#stats06")).to_contain_text("B °C")
    p.fill("#note06", "Cold morning")
    click("#add06")
    expect(q("#journal06")).to_contain_text("Cold morning")
    p.fill("#period06", "1")
    click("#start06")
    expect(q("#seriesCount")).to_contain_text("2")
    click("#start06")
    assert run("get('weather',[]).at(-1)[4]") == "simulation"
    run(
        """() => {
      window.usbTest={};
      const fake={
        async open(options){usbTest.opts=options},
        async close(){usbTest.closed=true},
        readable:new ReadableStream({start(c){usbTest.push=line=>c.enqueue(new TextEncoder().encode(line))}})
      };
      Object.defineProperty(navigator,"serial",{value:{requestPort:async()=>fake},configurable:true})
    }"""
    )
    q("#feed06").select_option("usb")
    click("#start06")
    run(r"""usbTest.push('25.7,4');usbTest.push('8,1020\r\n')""")
    expect(q("#last")).to_contain_text("25,7")
    expect(q("#seriesCount")).to_contain_text("пропуски 1")
    click("#start06")
    p.wait_for_function("usbTest.closed")
    assert run("get('weather',[]).at(-1)[4]") == "instrument"
    assert run("usbTest.opts.baudRate") == 115200
    click("#pixGrid")
    q("#oled").click(position={"x": 8, "y": 8})
    expect(q("#pixXY")).not_to_contain_text("—")
    for selector in ["#pixPNG", "#pixC"]:
        with p.expect_download() as f:
            click(selector)
        assert f.value.path().stat().st_size > 100
    click("#tabDesign")
    click("#caseEditor")
    expect(q("#caseFit")).to_contain_text("✓")
    p.fill("#mkW", "40")
    expect(q("#baseSTL")).to_be_disabled()
    p.fill("#mkW", "90")
    click("#fabricator details:has(#mkVents) > summary")
    q("#mkVents").check()
    q("#enableUSB").check()
    q("#mkDisplay").select_option("2")
    q("#mkLid").select_option("clip")
    for selector in ("#baseSTL", "#lidSTL", "#panelSVG"):
        with p.expect_download() as f:
            click(selector)
        assert f.value.path().stat().st_size > 100
    p.once("dialog", lambda d: d.accept())
    close()
    click("#tabRobot")
    click("aside .experiment summary")
    p.fill("#routeName", "Test")
    click("#keepRoute")
    click("#clear")
    click("#loadRoute")
    expect(q("#route button")).to_have_count(5)
    q("#routeFile").set_input_files(attachment("a.txt", "FLX"))
    expect(q("#routeIssue")).to_contain_text("3")
    q("#routeFile").set_input_files(attachment("b.txt", "FLW"))
    expect(q("#route button")).to_have_count(3)
    q('#route [data-n="0"]').drag_to(q('#route [data-n="1"]'))
    assert run("get('program','')") == "LFW"
    click("#world3d")
    click("#one3d")
    expect(q("#sensor")).to_contain_text("270°")
    click("#compare3d")
    expect(q("#stats3d")).to_contain_text("BFS")
    run("""document.querySelectorAll("#modal details").forEach(d=>d.open=true)""")
    q("#board3d").set_input_files(attachment("log.txt", "MOVE F\r\nMOVE B\r\n"))
    expect(q("#sensor")).to_contain_text("UART FB")
    click("#one3d")
    expect(q("#sensor")).to_contain_text("y 7")
    click("#one3d")
    run("document.querySelector('#arm').value=0")
    click("#pickup3d")
    run("document.querySelector('#arm').value=70")
    click("#bin03d")
    expect(q("#sort3d")).to_contain_text("1 / 4")
    close()
    click("#tabRetro")
    q("#practice").select_option("2")
    click("#play")
    p.wait_for_timeout(300)
    click("#play")
    click("#gridGame")
    click("#modal details summary")
    q("#levelImport").set_input_files(
        attachment("maze.json", json.dumps({"walls": [1, 7]}))
    )
    expect(q("#levelResult")).to_contain_text("Ошибка")
    q("#levelImport").set_input_files(
        attachment("maze.json", json.dumps({"walls": [1, 2]}))
    )
    expect(q("#levelResult")).to_contain_text("min 12")
    click("#useLevel")
    p.fill("#levelName", "maze")
    click("#saveLevel")
    close()
    assert run("!!validBackup(JSON.parse(JSON.stringify(backupData())))")
    run(
        "save('draft',{name:'Sample',p:Graph.make('dev',['analog','threshold','led'])})"
    )
    click("#tabMQTT")
    with p.expect_download() as f:
        click("#exportRule")
    assert json.loads(f.value.path().read_text())["rows"][0]["level"] == 500
    assert json.loads(f.value.path().read_text())["condition"] == [
        "gte",
        ["field", "analog"],
        500,
    ]
    click("#tabRC")
    q("main .experiment summary").first.click()
    run(
        """() => {
      window.volt={};
      const fake={async open(){},async close(){volt.closed=true},
        readable:new ReadableStream({start(c){volt.push=line=>c.enqueue(new TextEncoder().encode(line))}})
      };
      Object.defineProperty(navigator,"serial",{value:{requestPort:async()=>fake},configurable:true})
    }"""
    )
    click("#voltageUSB")
    run(r"""volt.push("4.45 V\r\n")""")
    expect(q("#voltageStatus")).to_contain_text("Просадка")
    run(r"""volt.push("5.06 V\n")""")
    expect(q("#voltageStatus")).to_contain_text("✓")
    click("#voltageUSB")
    p.wait_for_function("volt.closed")
    q("main .experiment summary").last.click()
    q("#rcPad1").hover()
    p.mouse.down()
    p.wait_for_timeout(240)
    p.mouse.up()
    expect(q("#rcResult")).to_contain_text("3 px")
    for name in ("Home", "Robot", "Lab", "Retro", "KVM", "RC", "MQTT", "Design"):
        run("location.hash=" + json.dumps(name))
        p.wait_for_timeout(160)
        p.set_viewport_size({"width": 320, "height": 760})
        run(
            "document.querySelectorAll('main .experiment details').forEach(d=>d.open=true)"
        )
        assert run("document.documentElement.scrollWidth<=innerWidth+1"), name
        p.set_viewport_size({"width": 1300, "height": 900})
    browser.close()
    assert not errors, errors
    print("Experiments · browser interactions, imports, exports and mobile width OK")
