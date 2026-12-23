"""Run against a fresh Studio server. Tests use throwaway browser profiles."""

import json, os, shutil, hashlib, zipfile
from playwright.sync_api import sync_playwright, expect

BASE = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/"

with sync_playwright() as pw:
    engine = os.environ.get("STUDIO_BROWSER", "chromium")
    if engine == "chromium":
        br = pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
    else:
        br = {"firefox": pw.firefox, "webkit": pw.webkit}[engine].launch(
            headless=os.getenv("STUDIO_HEADLESS", "1") != "0"
        )
    print(engine, br.version)
    p = br.new_context(viewport={"width": 1380, "height": 840}).new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("dialog", lambda d: d.accept())
    p.set_default_timeout(12000)
    q = p.locator
    js = p.evaluate
    click = p.click
    p.goto(BASE + "#Settings")
    expect(q("#profileSizes")).to_contain_text("Studio", timeout=3000)
    click("#tabFlow")
    for i in range(7):
        p.fill("#projectName", "Test " + str(i))
        click("#pinProject")
    click("#tabLibrary")
    click("#manageProjects")
    expect(q("[data-doc]")).to_have_count(7)
    p.fill("#docSearch", "Test 6")
    expect(q("[data-doc]:visible")).to_have_count(1)
    click("[data-doc]:visible [data-pin]")
    click("[data-doc]:visible [data-meta]")
    p.fill("#docTags", "FPV, 2026")
    p.fill("#docMemo", "Тест")
    click("#saveMeta")
    click("#tabHome")
    expect(q("#starredDocs")).to_contain_text("Test 6")
    click("#tabLibrary")
    click("#manageProjects")
    p.fill("#docSearch", "2026")
    expect(q("[data-doc]:visible")).to_have_count(1)
    click("[data-doc]:visible [data-trash]")
    click("#docBin")
    click("[data-restore-doc]")
    assert len(js("projectList('gallery')")) == 7
    click("#tabSettings")
    click("#revisionHistory")
    expect(q("[data-revision]")).to_have_count(5)
    click("#modal form button")
    with p.expect_download() as d:
        click("#zipProfile")
    with zipfile.ZipFile(d.value.path()) as archive:
        sums = json.loads(archive.read("SHA256.json"))
        assert len(sums) >= 8
        for path, digest in sums.items():
            assert hashlib.sha256(archive.read(path)).hexdigest() == digest
    raw = js("JSON.stringify(backupData())")
    old = js("JSON.stringify(localStorage)")
    q("#importProfile").set_input_files(
        dict(name="a.json", mimeType="application/json", buffer=raw.encode())
    )
    expect(q("#restorePreview")).to_contain_text("Test 6")
    click("#testRestore")
    expect(q("#restoreFeedback")).to_contain_text("OK")
    assert old == js("JSON.stringify(localStorage)")
    click("#applyRestore")
    expect(q("#studioHome")).to_be_visible()
    assert js("get('draft').name") == "Test 6"
    click("#tabSettings")
    before = js("JSON.stringify(localStorage)")
    click("#guestProfile")
    click("#tabFlow")
    p.fill("#projectName", "temporary")
    click("#pinProject")
    click("#tabSettings")
    assert before == js("JSON.stringify(localStorage)")
    click("#leaveGuest")
    assert js("get('draft').name") == "Test 6"
    print(
        "Backup preview and sandbox restore, guest, revisions, ZIP manifest, search, favorites and trash OK"
    )
    p.goto(BASE + "#Flow")
    p.wait_for_selector("#projectName")
    q2 = p.context.new_page()
    q2.goto(BASE + "#Flow")
    q2.wait_for_selector("#projectName")
    q2.fill("#projectName", "Neighbor")
    expect(q("#conflictWarning")).to_be_visible()
    p.fill("#projectName", "Local")
    assert q2.evaluate("get('draft').name") == "Neighbor"
    click("#conflictCopy")
    assert js("get('draft').name") == "Neighbor"
    assert js("projectList('gallery').some(x=>x.name==='Local')")
    q2.close()
    print("Concurrent drafts preserved OK")
    click("#tabSettings")
    click("#diagnostic")
    assert "Neighbor" not in p.inner_text("#diagnosticText")
    click("#modal form button")
    click("#accessLarge")
    for w in (320, 390, 768, 1380):
        p.set_viewport_size(dict(width=w, height=850))
        assert js("document.documentElement.scrollWidth<=innerWidth+1"), w
    p.set_viewport_size(dict(width=1380, height=840))
    js(
        """()=>{
       const rec={win:false,course:{map:0,points:[[0,4,20]],name:"marker"},config:{},time:1,mode:"angle",splits:[],
          frames:Array.from({length:3700},(_,i)=>[i/3699,0,0,0,0,0,0,0,0,0,0])};
       if(!LabKit.validRecord(rec))throw Error("bad fixture");
       fpvSet("records",[rec]);
       fpvSet("custom",[rec.course])
    }"""
    )
    p.reload()
    p.wait_for_function(
        "()=>localStorage.getItem(storageKey('fpv','records'))==='@mango-replays-v1'",
        timeout=14000,
    )
    p.reload()
    p.wait_for_selector("#profileSizes", timeout=12000)
    assert js("backupData().fpv.records[0].frames.length") == 3700
    data = js("JSON.stringify(backupData())")
    q("#importProfile").set_input_files(
        dict(name="one.json", mimeType="application/json", buffer=data.encode())
    )
    q("#restoreMode").select_option(label="custom · marker")
    click("#applyRestore")
    expect(q("#studioHome")).to_be_visible()
    assert js(
        "customRoutes()[0].name==='marker' && !get('draft') && !fpvGet('records')"
    )
    print("Verified IndexedDB replay migration and selective course import OK")
    click("#tabSettings")
    js(
        """()=>{
       window.backups=[];
       window.showDirectoryPicker=async()=>({getFileHandle:async()=>({
         createWritable:async()=>({write:async raw=>backups.push(raw),close:async()=>{}}),
         getFile:async()=>({text:async()=>backups.at(-1)})
       })})
       renderAgain()
    }"""
    )
    click("#schedule")
    p.wait_for_function("()=>backups.length===1")
    assert js("validBackup(JSON.parse(backups[0])).fpv.custom[0].name") == "marker"
    click("#schedule")
    click("#tabFlow")
    p.fill("#projectName", "Between tabs")
    click("#pinProject")
    click("#tabSettings")
    changed = js(
        """()=>{const b=JSON.parse(JSON.stringify(backupData()));b.lab.gallery[0].p.nodes[0].x+=50;return b}"""
    )
    q("#importProfile").set_input_files(
        dict(
            name="merge.json",
            mimeType="application/json",
            buffer=json.dumps(changed).encode(),
        )
    )
    q("#restoreMode").select_option(value="merge")
    q("#mergeOptions label").filter(has_text="gallery · Between tabs").locator(
        "select"
    ).select_option(value="b")
    click("#applyRestore")
    expect(q("#studioHome")).to_be_visible()
    assert (
        js("get('gallery')[0].p.nodes[0].x")
        == changed["lab"]["gallery"][0]["p"]["nodes"][0]["x"]
    )
    print("Scheduled folder write/read-back (mock) and merge by project OK")
    p.keyboard.press("Control+k")
    p.fill("#query", "квадрокоптер")
    expect(q("#found")).to_contain_text("FPV")
    p.keyboard.press("Escape")
    expect(q("#modal")).not_to_be_visible()
    p.keyboard.press("Control+k")
    p.keyboard.type("Flow")
    p.keyboard.press("Enter")
    expect(q("#projectName")).to_be_visible()
    for _ in range(50):
        if js("document.activeElement.id==='export'"):
            break
        p.keyboard.press("Tab")
    assert js("document.activeElement.id==='export'")
    with p.expect_download() as d:
        p.keyboard.press("Enter")
    assert json.loads(d.value.path().read_text())["version"] == 2
    js("fpvSet('model',LabKit.presets[1])")
    click("#tabLibrary")
    click("#keepDrone")
    previous = js("get('fleet')[0]")
    click("#manageProjects")
    q("#docType").select_option("fleet")
    click("[data-doc]:visible [data-meta]")
    p.fill("#docName", "Bird")
    click("#saveMeta")
    click("#closeDocs")
    expect(q("[data-drone]")).to_contain_text("Bird")
    assert js("get('fleet')") == [{**previous, "alias": "Bird"}]
    assert (
        js("validBackup(JSON.parse(JSON.stringify(backupData()))).lab.fleet[0].alias")
        == "Bird"
    )
    print("Saved build alias, preset and backup OK")
    assert not errors, errors
    print("Privacy-safe diagnostics and responsive settings OK")
    br.close()
