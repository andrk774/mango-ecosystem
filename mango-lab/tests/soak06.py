"""Chromium FPV lifecycle budget. Tracks WebGL contexts using weak references."""

import json, os, shutil, time
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

url = "http://127.0.0.1:" + os.environ.get("MANGO_PORT", "8790") + "/"
cycles = int(os.environ.get("STUDIO_CYCLES", "4"))
assert 0 < len(Path("Mango-Studio.html").read_bytes()) < 12 * 1024 * 1024
with sync_playwright() as pw:
    br = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    p = br.new_page()
    cdp = p.context.new_cdp_session(p)
    p.add_init_script(
        """(()=>{
        if(window===top)window.gls=new Set();
        const old=HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext=function(type,...args){
            const result=old.call(this,type,...args);
            if(result&&type.startsWith("webgl")&&this.id==='sky'&&!this.tracked){
                this.tracked=true;top.gls.add(new top.WeakRef(result))
            }
            return result;
        }
    })()"""
    )
    now = time.monotonic()
    p.goto(url)
    p.wait_for_selector("#studioHome")
    startup = time.monotonic() - now
    print(f"Startup {startup:.3f} s, {Path('Mango-Studio.html').stat().st_size} bytes")
    assert startup < 8
    errors = []
    p.on("pageerror", lambda err: errors.append(str(err)))
    stats = []
    for i in range(cycles):
        p.click("#tabFPV")
        f = p.frame_locator("#flightFrame")
        expect(f.locator("#fly")).to_be_enabled(timeout=30000)
        if i == 0:
            f.locator("#sky").evaluate(
                """el=>{
                const gl=el.getContext('webgl2'),ext=gl.getExtension('WEBGL_lose_context');
                el.addEventListener("webglcontextrestored",()=>el.dataset.restored="ok",{once:true});
                ext.loseContext();setTimeout(()=>ext.restoreContext(),350)
            }"""
            )
            expect(f.locator("#sky")).to_have_attribute(
                "data-restored", "ok", timeout=9500
            )
            print("WEBGL_lose_context restored OK")
        p.wait_for_timeout(int(os.getenv("STUDIO_DWELL_MS", "400")))
        live = "Array.from(gls).filter(r=>{const c=r.deref();return c&&!c.isContextLost()}).length"
        active = p.evaluate(live)
        assert active == 1, active
        p.click("#leaveFlight")
        p.wait_for_selector("#studioHome")
        p.wait_for_timeout(200)
        cdp.send("HeapProfiler.collectGarbage")
        cdp.send("HeapProfiler.collectGarbage")
        left = p.evaluate(live)
        row = dict(
            cycle=i + 1,
            active=active,
            remaining=left,
            seconds=round(time.monotonic() - now, 2),
            heap=cdp.send("Runtime.getHeapUsage")["usedSize"],
            frames=len(p.frames) - 1,
        )
        stats.append(row)
        print(json.dumps(row), flush=True)
        assert left == 0 and not row["frames"]
    assert not errors, errors
    assert stats[-1]["heap"] < stats[0]["heap"] + 16 * 1024**2
    br.close()
