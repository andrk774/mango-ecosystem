"""Cross-profile links, accessible commands and in-browser imports. No real devices."""

import os, shutil
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    errors = []

    def visit(width=1280):
        page = browser.new_page(viewport={"width": width, "height": 870})
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("dialog", lambda d: d.accept())
        page.set_default_timeout(14000)
        page.goto(base + "#Settings")
        page.wait_for_selector("#dual07")
        return page

    p = visit(390)
    q, js, click = p.locator, p.evaluate, p.click
    q(".quickPick").first.select_option("pinProject")
    q(".quickPick").nth(2).select_option("testFlow")
    click("[data-command07=pinProject]")
    expect(q("#toast")).to_contain_text("Электроника")
    assert not js("get('gallery',[]).length")
    q("#dual07").check()
    q("#scan07").check()
    click('#dock07 a[href="#Flow"]')
    expect(q("#gallery")).to_contain_text("Проекты / Projects")
    p.fill("#projectName", "Name / Имя")
    q("#projectName").blur()
    click("[data-command07=pinProject]")
    assert js("get('gallery')[0].name") == "Name / Имя"
    assert js("document.documentElement.scrollWidth<=innerWidth+1")
    p.set_viewport_size({"width": 1360, "height": 890})
    click("#lampLesson")
    expect(q("#lampSave")).to_contain_text("Сохранить / Save")
    for i, key in enumerate(["lampOut", "lampIn", "lampRun", "lampPress", "lampSave"]):
        expect(q("#" + key)).to_be_focused()
        p.keyboard.press("Enter")
        expect(q("#lessonProgress")).to_have_attribute("value", str(i + 1))
    click("#modal form button")
    click("#tabSettings")
    q("#scan07").uncheck()
    q("#dual07").uncheck()
    js("openProject(Graph.make('dev',['analog','threshold','led']),'Test')")
    q("#nodeNote").fill("goto #Flow/node-2 or #Flow/node-99")
    q("#nodeNote").blur()
    click("[data-ref07='99']")
    expect(q("#toast")).to_contain_text("отсутствует")
    for key, unit in [("ADC", "4095"), ("PWM", "50 %"), ("RSSI", "дБм")]:
        click("[data-term07=" + key + "] summary")
        expect(q("[data-term07=" + key + "]")).to_contain_text(unit)
    click("[data-ref07='2']")
    expect(q("#inspect strong").first).to_contain_text("#2")
    click("#assist")
    js("qs('#expert07').closest('details').open=true")
    click("#expert07")
    expect(q("#advice")).to_contain_text("Схема · #1")
    expect(q("#advice")).to_contain_text("Симуляция · ")
    click("#modal form button")
    print(
        "Mobile shortcuts, dual names, keyboard lamp, linked notes, three units and assistant origins OK"
    )

    def drop(name, mime, content, target):
        assert js(
            """([name,mime,content,target])=>{
            const dt = new DataTransfer();
            dt.items.add(new File([content],name,{type:mime}));
            const event = name=>document.body.dispatchEvent(new DragEvent(name,{dataTransfer:dt,bubbles:true,cancelable:true}));
            event('dragover');
            const valid=all('.drop07').length===1 && qs('#tab'+target).classList.contains('drop07');
            event('drop');
            return valid && !qs('.drop07')
        }""",
            [name, mime, content, target],
        )
        expect(q("#tab" + target)).to_have_attribute("aria-current", "page")

    drop("log.csv", "text/csv", "t,n\n1,9\n2,10", "Lab")
    expect(q("#logView07")).to_contain_text("9 … 10")
    click("#stopLog07")
    drop("shape.stl", "model/stl", "vertex 1 0 0\nvertex 0 0 0\nvertex 0 1 0", "Design")
    expect(q("#stl07")).to_be_visible()
    click("#modal form button")
    click("#tabSettings")
    with p.expect_download() as item:
        click("#zipProfile")
    q("#importProfile").set_input_files(
        {
            "name": "in.zip",
            "mimeType": "application/zip",
            "buffer": item.value.path().read_bytes(),
        }
    )
    expect(q("#integrity07")).to_contain_text("SHA-256")
    p.route("**/compile", lambda r: r.fulfill(json={"ok": True}))
    js("""()=>{window.labResult=callLab('/compile',{});Studio07.journal();dismiss()}""")
    assert js("window.labResult").get("ok")
    click("#notifications07")
    for text in [
        "Разбор таблицы",
        "Сводка",
        "Создание архива",
        "Каталог и CRC32",
        "Проверка профиля",
        "Ожидание сборки",
        "Чтение результата",
    ]:
        expect(q("#jobList07")).to_contain_text(text)
    click("#modal form button")
    print(
        "CSV/STL target and preview, background build (fixture), ZIP import/export stage log OK"
    )
    click("#tabRetro")
    click("#sprite07")
    js("qs('#labels07').closest('details').open=true")
    p.fill("#labels07", "Menu=Ё")
    click("#saveFont07")
    click("#modal form button")
    click("#tabFlow")
    click("#measureFlow")
    samples = "ms,A\n0,0\n12,0\n15,6\n18,0\n40,0"
    q("#meterCsv").fill(samples)
    q("#meterName").fill("Probe-07")
    q("#meterResult").fill("One pulse")
    click("#meterSavePulse")
    expect(q("#meterStatus")).to_contain_text("12…18 ms")
    assert q("#meterCsv").input_value() == samples
    run = js("Catalog.id('run',engineeringData().experiments07[0])")
    click("#modal form button")
    data = js(
        """()=>{
        fpvSet('custom',[{map:0,name:'Track-1',points:[[0,4,20]]}]);
        save('cases',[{name:'Tray',dims:[92,56,28,2]}]);
        Connect07.event("sim","ADC graph");Connect07.event("note","Exclude this note");
        return Object.fromEntries(Catalog.entries().map(e=>[e.key,e.uuid]))
    }"""
    )
    message = js(
        """key=>{
        const course=customRoutes()[0];
        const raw=fpvGet('records',[]);
        fpvSet('records',[{course},{course:{...course,map:1}}]);
        save('desk',{courseName:'Grade 1',course:[key]});
        const report=removalInfo07(course);
        fpvSet('records',raw);
        return report;
    }""",
        data["custom"],
    )
    assert (
        "Grade 1" in message
        and "этой версии · 1" in message
        and "названием · 1" in message
    )
    print("Same-name track disambiguation, related course and recorded pulse window OK")
    click("#tabLibrary")
    click("#book07")
    q("[data-book07]").locator("..").filter(has_text="ADC graph").locator(
        "input"
    ).check()
    q("[data-book07]").locator("..").filter(has_text="Tray").locator("input").check()
    q("[data-book07]").locator("..").filter(has_text="Probe-07").locator(
        "input"
    ).check()
    with p.expect_download() as item:
        click("#bookDownload")
    md = item.value.path().read_text()
    assert "#Lab/" + run in md and "One pulse" in md
    assert (
        "ADC graph" in md and "Exclude this note" not in md and "Name / Имя" not in md
    )
    assert "Mango-Studio.html#Library/" + data["cases"] in md
    event = js("Connect07.events().find(e=>e.type==='sim').at")
    assert "#Lab/log-" + str(event) in md
    raw = js("JSON.stringify(backupData())")
    dest = visit()
    dest.evaluate("data=>restoreWorkspace(data)", raw)
    dest.wait_for_selector("#studioHome")
    assert dest.evaluate("profile") != "Studio"
    dest.goto(base + "#Lab/log-" + str(event))
    expect(dest.locator("#targetEvent07")).to_contain_text("ADC graph")
    dest.goto(base + "#Lab/" + run)
    expect(dest.locator("#run07")).to_contain_text("One pulse")
    expect(dest.locator("#run07")).to_contain_text("12,0\n15,6\n18,0")
    expect(dest.locator("#run07")).not_to_contain_text("40,0")
    dest.goto(base + "#Library/" + data["cases"])
    expect(dest.locator("#dimW")).to_have_value("92")
    dest.goto(base + "#Retro")
    dest.click("#sprite07")
    expect(dest.locator("#coverage07")).to_contain_text("Menu=Ё → Ё")
    dest.goto(base + "#Library/" + data["custom"])
    dest.wait_for_selector("#flightFrame")
    expect(dest.frame_locator("#flightFrame").locator("#fly")).to_be_enabled(
        timeout=30000
    )
    assert dest.evaluate("location.hash").startswith("#FPV/track-")
    assert not errors, errors
    print(
        "Two isolated browser contexts · renamed profile, links to experiment, enclosure and track, font coverage and selective handbook OK"
    )
    browser.close()
