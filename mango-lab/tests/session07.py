"""Set STUDIO_MINUTES=120 for a two-hour journey. The default is a short smoke run."""

from pathlib import Path
import json, os, shutil, tempfile, time
from playwright.sync_api import sync_playwright, expect

folder = Path(os.getenv("SCREEN_DIR") or tempfile.mkdtemp())
url = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/"
duration = float(os.getenv("STUDIO_MINUTES", "0")) * 60
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    p = browser.new_page(viewport={"width": 1340, "height": 880})
    p.set_default_timeout(30000)
    cdp = p.context.new_cdp_session(p)
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("dialog", lambda d: d.accept())
    p.add_init_script(
        """(()=>{
      const active=new Set,add=setInterval,remove=clearInterval;
      window.setInterval=(...args)=>{const id=add(...args);active.add(id);return id};
      window.clearInterval=id=>{active.delete(id);remove(id)};
      window.intervalCount=()=>active.size;
    })()"""
    )
    p.goto(url)
    p.wait_for_function("()=>!!document.querySelector('#studioHome')").dispose()
    # A saved successful flight is not required for an editor lifetime check.
    p.evaluate(
        """()=>{
        const course={map:0,name:"Memory check",points:[[0,4,20]]};
        const rec={win:false,course,config:LabKit.presets[0],time:2,mode:"angle",splits:[1],
            frames:[[0,0,4,0,0,0,0,1,1,1,0],[2,0,10,0,0,0,0,1,8,.75,1]]};
        if(!LabKit.validRecord(rec)) throw Error("record");
        fpvSet("records",[rec]);
    }"""
    )
    click = p.click
    start = time.monotonic()
    rows = []
    while len(rows) < 2 or time.monotonic() - start < duration:
        name = "Soak " + str(len(rows) + 1)
        click("#tabFlow")
        p.fill("#projectName", name)
        if len(rows) < 80:
            click("#pinProject")
        click("#tabDesign")
        click("#caseEditor")
        p.wait_for_function("()=>!!document.querySelector('#caseView')").dispose()
        click("#modal form button")
        click("#tabFPV")
        f = p.frame_locator("#flightFrame")
        f.locator("#edit").click()
        f.locator("#editor").wait_for(state="visible")
        f.locator("#dismiss").click()
        f.locator("[data-act=journal]").first.click()
        f.locator("[data-record]").first.click()
        f.locator("#hud").wait_for(state="visible")
        f.locator("#hud [data-act=exit]").click()
        f.locator("#fly").click()
        f.locator("#hud").wait_for(state="visible")
        p.wait_for_timeout(450)
        f.locator("#hud [data-act=exit]").click()
        click("#leaveFlight")
        click("#tabSettings")
        with p.expect_download() as d:
            click("#exportProfile")
        raw = d.value.path().read_text()
        d.value.delete()
        assert p.evaluate("s=>validBackup(JSON.parse(s)).lab.draft.name", raw) == name
        if len(rows) < 80:
            assert json.loads(raw)["lab"]["gallery"][0]["name"] == name
        click("#tabHome")
        p.wait_for_function("()=>!!document.querySelector('#studioHome')").dispose()
        p.wait_for_timeout(400)
        cdp.send("HeapProfiler.collectGarbage")
        cdp.send("HeapProfiler.collectGarbage")
        row = dict(
            seconds=round(time.monotonic() - start, 2),
            heap=cdp.send("Runtime.getHeapUsage")["usedSize"],
            intervals=p.evaluate("intervalCount()"),
            **cdp.send("Memory.getDOMCounters"),
        )
        rows.append(row)
        print(row, flush=True)
        (folder / "studio-session.json").write_text(json.dumps(rows, indent=2))
        limit = max(r["heap"] for r in rows)
        points = " ".join(
            str(round(i * 600 / max(1, len(rows) - 1)))
            + ","
            + str(round(190 - 170 * r["heap"] / limit))
            for i, r in enumerate(rows)
        )
        (folder / "studio-session.svg").write_text(
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 650 220"><rect width="650" height="220" fill="white"/><text x="10" y="16">JS · max {limit} B · {len(rows)} cycles</text><polyline transform="translate(15)" points="{points}" fill="none" stroke="#00745c" stroke-width="2"/></svg>'
        )
        assert not errors, errors
        assert len(p.frames) == 1 and row["intervals"] == rows[0]["intervals"]
        assert row["jsEventListeners"] <= rows[0]["jsEventListeners"] + 15, rows
    assert abs(rows[-1]["heap"] - rows[0]["heap"]) < 16 * 1024 * 1024
    browser.close()
