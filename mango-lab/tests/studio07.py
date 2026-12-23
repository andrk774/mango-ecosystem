"""Studio 0.7 integration checks. Fresh context, no real user data or API keys."""

import io
import json
import os
import shutil
import zipfile
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/"

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    p = browser.new_page(viewport={"width": 1320, "height": 900})
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("dialog", lambda d: d.accept())
    p.set_default_timeout(18000)
    q, click, js = p.locator, p.click, p.evaluate
    p.goto(base)
    p.wait_for_selector("#studioHome")
    assert not js(
        "document.querySelector('#flightSource').textContent.includes('three')"
    )
    click('a[href="#Flow/lamp"]')
    for key in ["lampOut", "lampIn", "lampRun", "lampPress", "lampSave"]:
        click("#" + key)
    click("#modal form button")
    js(
        """()=>{
      const course={map:0,name:'broken-course',points:[[0,4,20]]};
      const rec={win:false,course,config:LabKit.presets[0],time:1,mode:'angle',splits:[1],
      frames:[[0,0,4,0,0,0,0,1,1,1,0],[1,0,10,0,0,0,0,1,8,.75,1]]};
      if(!LabKit.validRecord(rec))throw Error('fixture');
      fpvSet('custom',[course]);fpvSet('records',[rec]);
      save('cases',[{name:'Tray',dims:[90,56,28,2]}]);
      const notes=[0,1].map(i=>({note:String(i),photo:'data:image/jpeg;base64,'+'ABCD'.repeat(350)}));
      save('journal06',notes);
      if(get('journal06')[1].photo!==notes[1].photo||localStorage[storageKey('lab','journal06')].length>=JSON.stringify(notes).length)throw Error('photo')
    }"""
    )
    click("#tabSettings")
    with p.expect_download() as d:
        click("#zipProfile")
    blob = d.value.path().read_bytes()
    old = js("JSON.stringify(localStorage)")

    def restore(data):
        q("#importProfile").set_input_files(
            dict(name="backup.zip", mimeType="application/zip", buffer=bytes(data))
        )
        expect(q("#integrity07")).to_be_visible()

    restore(blob)
    expect(q("#integrity07")).to_contain_text("SHA-256")
    assert old == js("JSON.stringify(localStorage)")
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        name = next(n for n in z.namelist() if n.startswith("custom/"))
        entry = z.getinfo(name)
    damaged = bytearray(blob)
    damaged[entry.header_offset + 30 + len(name) + 5] ^= 1
    restore(damaged)
    expect(q("#integrity07")).to_contain_text(name)
    expect(q("#restorePreview")).to_contain_text("Tray")
    assert old == js("JSON.stringify(localStorage)")
    assert js(
        """async()=>{
      const a=JSON.parse(JSON.stringify(backupData())),b=structuredClone(a),c=structuredClone(a);
      b.lab.caption='changed';delete c.lab.cases;c.fpv.custom=[];delete c.fpv.selected;
      const d=await Recovery07.delta(a,b),e=await Recovery07.delta(b,c);
      let rejected=false;
      try{await Recovery07.apply(a,e)}catch{rejected=true}
      const out=await Recovery07.apply(await Recovery07.apply(a,d),e);
      await Recovery07.shelf('save','before',a);
      if(!JSON.parse(await Recovery07.shelf('read','before')).lab.cases.length)throw Error('checkpoint');
      await Recovery07.shelf('share','demo',a);
      const results=await Promise.all([1,2].map(()=>Recovery07.shelf('take','demo')));
      return rejected&&results.filter(Boolean).length===1&&JSON.stringify(out)===JSON.stringify(c)
    }"""
    )
    assert js(
        """()=>{
      const before=JSON.stringify(localStorage),raw=JSON.stringify(backupData()),write=Storage.prototype.setItem;
      let i=0;
      try{
        Storage.prototype.setItem=function(...args){if(++i===3)throw Error('simulated interruption');write.apply(this,args)};
        restoreWorkspace(raw);return false;
      }catch{return i===3&&JSON.stringify(localStorage)===before}
      finally{Storage.prototype.setItem=write}
    }"""
    )
    print(
        "ZIP inspection, damaged member, atomic snapshots, rollback, single use, deduplication and chained delta OK",
        flush=True,
    )
    click("#tabFPV")
    f = p.frame_locator("#flightFrame")
    f.locator("[data-act=journal]").first.click()
    f.locator("[data-lab-flight]").first.click()
    expect(q("#plots07 svg")).to_have_count(3)
    q("#time07").fill("1")
    expect(q("#stats07")).to_contain_text("LED ● ON")
    expect(q("#read072")).to_contain_text("75")
    click("#room07")
    expect(q("#lightReading")).to_contain_text("ON")
    q("#light07").fill("800")
    expect(q("#lightReading")).to_contain_text("OFF")
    click("#modal form button")
    print(
        "FPV journal → synchronized telemetry, gate LED and virtual room OK", flush=True
    )
    click("#tabHome")
    click("#lesson07")
    click("#ready07")
    expect(q("#answer07")).to_contain_text("Готово")
    assert js(
        """()=>{
      const p=Graph.make('dev',['button','led']);
      p.nodes[0].note='TEACHER_SECRET';p.extra='TEACHER_SECRET';
      if(JSON.stringify(Classroom07.clean(p)).includes('TEACHER_SECRET'))return false;
      const lesson={id:'led',starter:p,boardLock:true,led:'010'};
      const rows=Array.from({length:19},(_,i)=>({id:'s'+(i%18),format:'studio-work-1',lesson:'led',p}));
      rows.push(null);
      const r=Classroom07.evaluate(lesson,rows,['s0','absent'],[10,30,20,20,20]);
      const wrong=Classroom07.evaluate({...lesson,led:'011'},[rows[0]],[],[10,30,20,20,20]);
      return r.attempts[18].attempt===2&&r.bad===1&&r.missing[0]==='absent'&&r.attempts[0].score===100&&wrong.attempts[0].score===80;
    }"""
    )
    q("#modal details").first.locator("summary").click()
    with p.expect_download() as lesson:
        click("#offline07")
    with zipfile.ZipFile(lesson.value.path()) as z:
        assert (
            z.testzip() is None
            and json.loads(z.read("lesson.json"))["starter"]["edges"] == []
        )
    click("#modal form button")
    print(
        "Lesson export, 20 submissions, duplicates, damaged and missing work, teacher privacy and scoring OK",
        flush=True,
    )
    click("#tabAssistant")
    click("#askFlow")
    js("qs('#cloud').closest('details').open=true")
    q("#task").fill("password=do-not-send")
    click("#previewCloud")
    expect(q("#cloud")).to_be_disabled()
    expect(q("#advice")).to_contain_text("учётные данные")
    q("#task").fill("свет по кнопке")
    click("#suggest")
    click("#testAdvice07")
    expect(q("#advice")).to_contain_text("После")
    q("#reason07").fill("GPIO занят")
    click("#reject07")
    click("#suggest")
    expect(q("#advice")).to_contain_text("GPIO занят")
    js("save('draft',{name:'neighbor',p:Graph.make()})")
    click("#useProposal")
    expect(q("#advice")).to_contain_text("Проект изменился")
    click("#modal form button")
    click("#tabSettings")
    q("#bigLog07").set_input_files(
        dict(name="large.csv", mimeType="text/csv", buffer=b"s,x\n" + b"0,5\n" * 100000)
    )
    expect(q("#logView07")).to_contain_text("100000")
    click("#stopLog07")
    print(
        "Assistant privacy, stale proposal, simulator, rejection history and 100k CSV worker OK",
        flush=True,
    )
    restore(damaged)
    click("#applyRestore")
    p.wait_for_selector("#studioHome")
    assert js(
        "profile!=='Studio'&&!customRoutes().length&&get('cases').length===1&&get('gallery').length>0"
    )
    p.add_init_script(
        "if(window===top)sessionStorage.setItem('mango.boot.incomplete','2')"
    )
    p.reload()
    expect(q("#emergency07")).to_be_visible()
    click("#tabFPV")
    expect(q("#keepDrone")).to_be_visible()
    expect(q("#flightFrame")).to_have_count(0)
    print("Isolated salvage and safe boot OK", flush=True)
    assert not errors, errors
    browser.close()
