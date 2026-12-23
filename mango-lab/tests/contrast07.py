"""Report contrast of opaque text against solid, computed backgrounds by theme."""

import os, shutil, json
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    p = browser.new_page()
    p.goto("http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/#Settings")
    p.wait_for_selector("#profileSizes")
    for theme in ["light", "night", "light-contrast", "night-contrast"]:
        if theme == "light-contrast":
            p.click("#accessContrast")
        if theme != "light":
            p.click("#theme")
        p.wait_for_timeout(400)
        summary = p.evaluate(
            """()=>{
          const rgb=s=>s?.match(/^rgb\\((\\d+), (\\d+), (\\d+)\\)$/)?.slice(1).map(Number);
          const y=c=>c.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
          const cases=[],skipped=[];
          const disabled=document.querySelector("#markDelete");
          disabled.disabled=true;
          for(const el of document.querySelectorAll('nav button,main button,main summary')){
            if(!el.offsetWidth||!el.textContent.trim())continue;
            let t=el,bg;
            while(t&&!bg){bg=rgb(getComputedStyle(t).backgroundColor);t=t.parentElement}
            const fg=rgb(getComputedStyle(el).color);
            if(!fg||!bg){skipped.push(el.id);continue}
            const opacity=+getComputedStyle(el).opacity;
            const ink=fg.map((v,i)=>v*opacity+bg[i]*(1-opacity));
            const ratio=(Math.max(y(ink),y(bg))+.05)/(Math.min(y(ink),y(bg))+.05);
            const state=el.disabled?'disabled':el.hasAttribute('aria-current')?'selected':'regular';
            cases.push([el.id||el.textContent.trim().slice(0,30),state,fg,bg,+ratio.toFixed(2)])
          }
          return {tested:cases.length,states:[...new Set(cases.map(r=>r[1]))],below:cases.filter(r=>r[4]<4.5),skipped:skipped.length}
        }"""
        )
        assert summary["tested"] > 12 and set(summary["states"]) == {
            "selected",
            "regular",
            "disabled",
        }
        print(theme, json.dumps(summary, ensure_ascii=False))
    browser.close()
