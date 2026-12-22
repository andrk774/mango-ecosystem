"""Browser tests. Run with dist/race.cjs on 127.0.0.1:8791. No hardware required."""
import os
import shutil
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

out = Path(sys.argv[1] if len(sys.argv)>1 else tempfile.mkdtemp())
out.mkdir(exist_ok=True,parents=True)
root = Path(__file__).resolve().parents[1]
url = "http://127.0.0.1:"+os.getenv("FPV_PORT","8791")+"/"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=shutil.which("chromium"), args=["--enable-unsafe-swiftshader","--use-angle=swiftshader"])
    errors=[]
    def page_for(server=False):
        page=browser.new_page(viewport={"width":840,"height":590},accept_downloads=True,has_touch=True)
        page.on("pageerror",lambda e:errors.append(str(e)))
        page.on("console",lambda m:errors.append(m.text) if m.type=="error" and "404" not in m.text else None)
        page.set_default_timeout(30000)
        if not server:
            page.route(url,lambda r:r.fulfill(path=root/"Mango-FPV.html",content_type="text/html"))
        page.goto(url)
        page.wait_for_selector("#fly:enabled")
        return page
    a=page_for()
    click=a.click
    q=a.locator
    def shot(key):
        a.wait_for_timeout(400)
        a.screenshot(path=out/(key+".png"))
    click('[data-act="settings"]')
    a.check("#touch")
    a.evaluate("Object.defineProperty(navigator,'getGamepads',{value:()=>[{id:'Mock HID',connected:true,axes:[1,-1,0,0]}]})")
    a.check("#padOn")
    expect(q("#ch1")).to_have_text("100%")
    a.uncheck("#padOn")
    click("#save")
    click('[data-act="hangar"]')
    click('[data-model="1"]')
    click("#apply")
    expect(q("#machine")).to_contain_text("Sprint")
    click('[data-act="hangar"]')
    click('[data-model="0"]')
    click("#apply")
    print("HID, hangar OK",flush=True)
    click('#edit')
    click('#clear')
    a.fill("#trackName","Тест <трек>")
    a.locator("#editor").scroll_into_view_if_needed()
    r=a.locator("#editor").bounding_box()
    a.mouse.click(r["x"]+r["width"]/2,r["y"]+r["height"]*81/112)
    with a.expect_download() as d:
        click("#export")
    file=d.value.path()
    click("#clear")
    a.set_input_files("#file",file)
    expect(q("#gateNum")).to_contain_text("№1")
    click("#save")
    expect(q("#name")).to_have_text("Тест <трек>")
    click("#fly")
    click("#pause")
    click('[data-act="resume"]')
    a.keyboard.down("ArrowUp")
    a.wait_for_selector("#sheet[open]",timeout=65000)
    a.keyboard.up("ArrowUp")
    expect(q("h2").first).to_have_text("Личный рекорд")
    click('[data-record="0"]')
    click("#speed")
    expect(q("#speed")).to_have_text("2×")
    a.evaluate("const el=document.getElementById('seek');el.value=1;el.dispatchEvent(new Event('input'))")
    click('[data-act="exit"]')
    click('#fly')
    expect(q("#posInfo")).to_contain_text("Рекорд",timeout=8000)
    click('[data-act="exit"]')
    a.reload()
    a.wait_for_selector('#fly:enabled')
    click('[data-act="journal"]')
    expect(q("[data-record]")).to_contain_text("Тест <трек>")
    click("#dismiss")
    print("Editor, record, replay, ghost, reload OK",flush=True)
    a.evaluate(r"""Object.defineProperty(navigator,'serial',{value:{
      requestPort:async()=>({open:async(opts)=>{if(opts.baudRate!==115200)throw Error('baud')},
      readable:new ReadableStream({start(c){
       for(const chunk of ['MANGO-GATE 1\r\nGA','TE,1,400\nGATE,2,164','40\n'])c.enqueue(new TextEncoder().encode(chunk))
      }}),close:async()=>{}})}})""")
    click('[data-act="tools"]')
    click('[data-act="timing"]')
    click("#usb")
    expect(q("#results")).to_contain_text("0:16.04")
    with a.expect_download() as csv:
        click("#csv")
    assert '1,16.040' in csv.value.path().read_text()
    click("#dismiss")
    print("Simulated Web Serial and CSV OK",flush=True)
    a.set_viewport_size({"width":390,"height":844})
    click('[data-act="school"]')
    click('[data-lesson="1"]')
    r=q("#rightJoy").bounding_box()
    a.mouse.move(r["x"]+r["width"]/2,r["y"]+r["height"]/2)
    a.mouse.down()
    a.mouse.move(r["x"]+r["width"]/2,r["y"]+4)
    a.wait_for_function("!document.querySelector('#telemetry').innerText.startsWith('0 ') && document.querySelector('#telemetry').innerText.includes('км/ч')")
    shot("FPV-touch")
    a.mouse.up()
    click('[data-act="exit"]')
    a.close()
    print("Phone joystick OK",flush=True)
    a,b=page_for(True),page_for(True)
    for page,name in [(a,"Пилот A"),(b,"Пилот Б")]:
        page.click('[data-act="online"]')
        page.fill('#nick',name)
    a.click('#create')
    a.wait_for_selector('#go')
    code=a.locator('h2').text_content().split()[-1]
    b.fill('#code',code)
    b.click('#join')
    a.click('#go')
    for page in [a,b]:
        page.wait_for_selector('#hud:visible')
        page.keyboard.down("KeyS")
    for page in [a,b]:
        expect(page.locator("#sheet h2")).to_have_text("Итоги гонки",timeout=40000)
        expect(page.locator("#content")).to_contain_text("Пилот Б")
        page.click('#sheet [data-act="exit"]')
    print("2 browser rooms clients OK",flush=True)
    browser.close()
    assert not errors,errors
