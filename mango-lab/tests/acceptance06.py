"""Chromium stand-ins only. Check navigation names via Chromium's accessibility tree."""

import os, shutil
from playwright.sync_api import expect, sync_playwright

base = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/"
race = "http://127.0.0.1:" + os.getenv("FPV_PORT", "8791") + "/"

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    errors = []

    def new_page(width, scale=1):
        page = browser.new_page(
            viewport={"width": width, "height": 830}, device_scale_factor=scale
        )
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_default_timeout(15000)
        return page

    p = new_page(1320)
    p.goto(base)
    q = p.locator
    expect(q("#studioHome")).to_be_visible()
    side = p.context.new_cdp_session(p)
    for lang in ("ru", "en"):
        expect(q("html")).to_have_attribute("lang", lang)
        labels = p.evaluate("studios.map(([name])=>navLabel(name))")
        nodes = side.send("Accessibility.getFullAXTree")["nodes"]
        names = [
            n.get("name", {}).get("value")
            for n in nodes
            if not n["ignored"] and n["role"]["value"] == "button"
        ]
        assert len(labels) == 15 and set(labels) <= set(names), set(labels) - set(names)
        expect(q("#tabHome")).to_have_attribute("aria-current", "page")
        p.click("#locale")
    print("Chromium accessibility tree · 15 navigation names · RU/EN OK", flush=True)

    p.click("#tabFlow")
    p.click("#pins")
    assert p.evaluate(
        """()=>{
      for(const [id,board] of Object.entries(Graph.boards)){
        const [orientation,...columns]=pinHeaders[id];
        const flat=columns.flat();
        if(!["↑","↓"].includes(orientation)||!board.reserved)throw Error(id);
        for(const pin of new Set([...board.pins,...board.adc,...board.i2c??[],...board.spi??[]]))
          if(flat.filter(p=>p===pin).length!==1) throw Error(id+" "+pin);
        const plan = new Map(Graph.plan(Graph.make(id)));
        const card = document.createElement("div");
        card.innerHTML=pinDiagram(id,plan);
        if(card.querySelectorAll(".used").length!==plan.size) throw Error(id+" map");
      }
      return true;
    }"""
    )
    assert p.evaluate("StudioAccess.unit(12.5,'mA',2)") == "12,50 мА"
    p.click("#locale")
    assert p.evaluate("StudioAccess.unit(12.5,'mA',2)") == "12.50 mA"
    p.click("#locale")
    print(
        "All 11 header maps cover GPIO, ADC and buses. Locale-specific units OK",
        flush=True,
    )

    p.click("#tabRetro")
    p.click("#gridGame")
    p.click("#editMap")
    p.click('#maze button[aria-label="2"]')
    dialogs = []

    def reject(d):
        dialogs.append(d.message)
        d.dismiss()

    p.once("dialog", reject)
    p.keyboard.press("Escape")
    expect(q("#modal")).to_be_visible()
    assert len(dialogs) == 1
    p.once("dialog", reject)
    p.click("#modal form button")
    expect(q("#modal")).to_be_visible()
    assert len(dialogs) == 2
    p.once("dialog", lambda d: d.accept())
    p.keyboard.press("Escape")
    expect(q("#modal")).to_be_hidden()
    p.click("#tabFlow")
    p.click("#usb")
    expect(q("#log")).to_have_attribute("aria-live", "polite")
    p.click("#source")
    q(".editor textarea").fill("unsaved")
    p.once("dialog", reject)
    p.click("#tabHome")
    expect(q(".editor textarea")).to_have_value("unsaved")
    expect(q("#tabFlow")).to_have_attribute("aria-current", "page")
    p.wait_for_function("location.hash==='#Flow'")
    assert len(dialogs) == 3, dialogs
    p.close()
    print(
        "Dialog escape, form close and page exit preserve edits when cancelled OK",
        flush=True,
    )

    # 1280/640 logical px at 2x browser zoom, i.e. 640/320 CSS px.
    for width in [640, 320]:
        p = new_page(width, 2)
        p.goto(base)
        expect(p.locator("#studioHome")).to_be_visible()
        p.locator("#openMenu").focus()
        p.keyboard.press("Enter")
        expect(p.locator("#tabHome")).to_be_focused()
        p.keyboard.press("Escape")
        expect(p.locator("#openMenu")).to_be_focused()
        expect(p.locator("#openMenu")).to_have_attribute("aria-expanded", "false")
        for lang in ["ru", "en"]:
            if lang == "en":
                p.evaluate("qs('#locale').click()")
            for name in p.evaluate("studios.map(s=>s[0])"):
                p.evaluate("name=>navigate(name)", name)
                if name == "FPV":
                    expect(
                        p.frame_locator("#flightFrame").locator("#fly")
                    ).to_be_enabled(timeout=30000)
                overflow = p.evaluate(
                    """()=>{
                  const els=[...document.querySelectorAll("main button,main .button,#prefs button,#flightBar a")].filter(x=>x.offsetWidth && !x.closest("details:not([open])"))
                  return [document.documentElement.scrollWidth-innerWidth,
                    els.filter(x=>x.scrollWidth>x.clientWidth+2 && x.innerText.trim()).map(x=>x.id||x.innerText)]
                }"""
                )
                assert overflow[0] <= 1 and not overflow[1], (
                    width,
                    lang,
                    name,
                    overflow,
                )
        p.close()
        print("2x layout ·", width, "CSS px · 15 sections · RU/EN OK", flush=True)

    # Double the computed font size of each visible button independently.
    # Check text-only zoom separately from viewport reflow.
    for width in (320, 1366):
        p = new_page(width)
        p.goto(base)
        expect(p.locator("#studioHome")).to_be_visible()
        for name in p.evaluate("studios.map(s=>s[0]).filter(s=>s!=='FPV')"):
            issues = p.evaluate(
                """name=>{
              prefs();
              navigate(name);
              const els=[...document.querySelectorAll("main button,main .button,#prefs button,nav button")].filter(x=>x.offsetWidth&&!x.closest("details:not([open])"));
              const previous=els.map(x=>x.style.fontSize);
              const sizes=els.map(x=>parseFloat(getComputedStyle(x).fontSize));
              els.forEach((el,i)=>el.style.fontSize=(sizes[i]*2)+"px");
              const errors=els.filter(x=>x.scrollWidth>x.clientWidth+2 && x.innerText.trim()).map(x=>x.id||x.innerText);
              if(document.documentElement.scrollWidth>innerWidth+1)errors.push("viewport");
              // The navigation bar is shared between routes. Don't double it again.
              els.forEach((el,i)=>el.style.fontSize=previous[i]);
              return errors;
            }""",
                name,
            )
            assert not issues, (width, name, issues)
        p.close()
    print("Double-size button labels on 14 non-flight screens OK", flush=True)
    p = new_page(1100)
    p.goto(race)
    p.click("#fpvLocale")
    p.wait_for_selector("html[lang=en] #fly:enabled")
    for selector in [
        "#home",
        "[data-act=school]",
        "[data-act=hangar]",
        "[data-act=settings]",
        "[data-act=online]",
        "#edit",
    ]:
        if selector != "#home":
            p.click(selector)
        visible = p.locator("#home" if selector == "#home" else "#sheet").inner_text()
        assert not any("А" <= c <= "я" for c in visible), (selector, visible[:700])
        if selector not in ("#home", "#edit"):
            p.click("#dismiss")
    p.fill("#trackName", "Тест")
    p.once("dialog", reject)
    p.click("#dismiss")
    expect(p.locator("#trackName")).to_have_value("Тест")
    p.click("#world")
    p.select_option("#brush", "hill")
    p.locator("#builder").click(position={"x": 310, "y": 135})
    p.select_option("#terrainRadius", "0")
    p.select_option("#brush", "soften")
    expect(p.locator("#terrainRadius")).to_have_value("5")
    expect(p.locator("#terrainRadius option").first).to_have_js_property(
        "disabled", True
    )
    p.locator("#builder").click(position={"x": 310, "y": 135})
    p.click("#back")
    assert p.evaluate("window.studioDirty()")
    assert p.evaluate(
        "JSON.parse(localStorage.getItem('fpv1.draft')).objects.some(p=>p[0]==='hill')"
    )
    p.once("dialog", lambda d: d.accept())
    p.click("#dismiss")
    p.click("[data-act=online]")
    p.click("#phone")
    expect(p.locator("#pair [role=status]")).to_contain_text("Local only")
    expect(p.locator("#pair svg[role=img]")).to_be_visible()
    p.close()
    assert not errors, errors
    print("Standalone FPV English, terrain brush, draft protection and QR status OK")
    browser.close()
