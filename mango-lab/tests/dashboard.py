import json
import os
import shutil
import socket
import subprocess as sp
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
exe = Path(sys.argv[1]).resolve()
screens = Path(sys.argv[2]) if len(sys.argv) > 2 else None


def available():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


with tempfile.TemporaryDirectory() as tmp:
    config = Path(tmp) / "mango.json"
    sp.run([exe, "-init"], cwd=tmp, check=True)
    cfg = json.loads(config.read_text())
    cfg.update(Panel=f"127.0.0.1:{available()}", Address=f"127.0.0.1:{available()}")
    config.write_text(json.dumps(cfg))
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=shutil.which("chromium"))
        p = b.new_page(
            http_credentials={"username": "admin", "password": cfg["AdminPassword"]},
            viewport={"width": 1152, "height": 740},
        )
        p.set_default_timeout(7000)
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        server = sp.Popen([exe], cwd=tmp, stdout=sp.DEVNULL, stderr=sp.DEVNULL)
        client = None
        try:
            for _ in range(50):
                try:
                    with socket.create_connection(
                        ("127.0.0.1", int(cfg["Panel"].split(":")[1])), timeout=0.5
                    ):
                        break
                except OSError:
                    time.sleep(0.05)
            client = sp.Popen(
                [os.environ.get("DEVICE_PY", sys.executable), root / "mqtt/device.py"],
                cwd=tmp,
                stdout=sp.DEVNULL,
            )
            p.goto("http://" + cfg["Panel"])
            card = p.locator("article").first
            expect(card.locator("i")).to_contain_text("В сети")
            for key, result in [("Вкл", "on"), ("Проверить", "pong"), ("Выкл", "off")]:
                card.get_by_role("button", name=key, exact=True).click()
                expect(card.locator("pre").nth(int(result == "pong"))).to_contain_text(
                    result, timeout=6800
                )
            p.click("summary")
            card.locator("input").check()
            expect(card.locator("canvas")).to_be_visible()
            p.fill("#field", "counter")
            p.fill("#threshold", "3")
            p.select_option("#op", "on")
            p.click("#automate")
            p.click('[data-group="ping"]')
            expect(p.locator("#rule")).to_contain_text("Готово")
            p.click('[data-group="ping"]')
            expect(card.locator("pre").first).to_have_text("on", timeout=8500)
            expect(p.locator("#rule")).to_contain_text("Порог пересечён")
            p.click("#automate")
            assert not errors, errors
            if screens:
                p.screenshot(path=screens / "MQTT.png", full_page=True)
            p.set_viewport_size({"width": 340, "height": 800})
            assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
            print("Dashboard → MQTT → demo → state and telemetry OK")
            # Use two in-memory topics so the test never needs a second board.
            result = p.evaluate(
                """()=>{
                for(const name of ['old-name','new-name']){
                    const card = document.querySelector('article').cloneNode(true);
                    cards.set(name,card);
                    hist.set(name,{points:name==='old-name'?[1,2]:[3],field:'V'});
                    byId(name==='old-name'?'oldTopic':'newTopic').add(new Option(name,name,true,true));
                }
                byId('keepRenames07').click();
                byId('link07').click();
                return hist.get('new-name')
            }"""
            )
            assert result["boundary"] == 2 and result["points"] == [1, 2, 3]
            p.reload()
            expect(p.locator("#renames07")).to_contain_text("old-name → new-name")
            p.evaluate("byId('clearRenames07').click()")
            p.reload()
            expect(p.locator("#renames07")).to_have_text("")
            assert not errors, errors
            print("MQTT · joined chart, opt-in rename history and clear OK")
        finally:
            if client:
                client.terminate()
                client.wait(timeout=5)
            server.terminate()
            server.wait(timeout=5)
            b.close()
