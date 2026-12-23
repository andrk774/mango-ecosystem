"""Local simulated streams for RC, KVM and the MQTT dashboard."""

import json
import shutil
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    errors = []
    expect.set_options(timeout=15000)
    for mode in ("RC", "KVM", "MQTT"):
        page = browser.new_page(viewport={"width": 360, "height": 810})
        page.set_default_timeout(15000)
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("dialog", lambda dlg: dlg.dismiss())
        if mode != "MQTT":
            doc = (root / "common/control.html").read_text().replace("__NAME__", mode)
        else:
            doc = (root / "mqtt/panel.html").read_text()
        bind = "http://127.0.0.1:44031/"
        click = page.click
        q = page.locator
        img = page.screenshot(type="jpeg")
        commands, flags, topics = [], {"stream": True, "permit": True, "n": 0}, []

        def serve(route):
            request = route.request
            path = request.url[len(bind) :]
            if path == "":
                route.fulfill(content_type="text/html; charset=utf-8", body=doc)
            elif path == "frame":
                if not flags["permit"]:
                    route.fulfill(status=423)
                else:
                    if flags["stream"]:
                        flags["n"] += 1
                    route.fulfill(
                        headers={"X-Mango-Frame": str(flags["n"])},
                        content_type="image/jpeg",
                        body=img,
                    )
            elif path == "input":
                commands.append(request.post_data.split(":", 1)[1])
                route.fulfill(status=200, body="ok")
            elif path == "command":
                commands.append(json.loads(request.post_data))
                route.fulfill(status=202)
            elif path.startswith("api"):
                if path != "api":
                    topics.append(path)
                else:
                    flags["n"] += 1
                usage = dict(Count=1, Cached=False, Bytes=15, Hz=0.125)
                route.fulfill(
                    headers={"X-Cert-Expires": "2001-01-01T00:00:00Z"},
                    json=[
                        dict(
                            ID="desk",
                            Online=True,
                            State="on",
                            Pending=False,
                            Confirmed=True,
                            Requested="on",
                            DelayMS=7,
                            Missed=1,
                            Inflight=0,
                            Sample=str(flags["n"]),
                            StateUsage=usage,
                            TelemetryUsage=usage,
                            CommandUsage=usage,
                            Telemetry=json.dumps(
                                dict(
                                    temperature=flags.get("temp", 15),
                                    humidity=43,
                                    light=125,
                                )
                            ),
                        )
                    ],
                )
            else:
                route.fulfill(status=404)

        page.route(bind + "**", serve)
        page.goto(bind)
        if mode == "MQTT":
            click("#inspect")
            expect(q("#certificate")).to_contain_text("⚠")
            expect(q(".usage")).to_contain_text("45 B")
            expect(q(".reply")).to_contain_text("7 мс")
            q("#template").select_option(label="Мастерская")
            expect(q("canvas")).to_be_hidden()
            q("#template").select_option(label="Теплица")
            expect(q("canvas")).to_be_visible()
            q("#topics").select_option("mango/desk/state")
            click("#watchBtn")
            expect(q("#watch")).to_contain_text("on")
            assert topics and "state" in topics[0] and "telemetry" not in topics[0]
            with page.expect_download() as download:
                click("#report")
            assert json.loads(download.value.path().read_text())["report"][0][
                "compatible"
            ]
            click("#capture")
            page.wait_for_timeout(3200)
            with page.expect_download() as download:
                click("#capture")
            data = download.value.path().read_text()
            assert "desk" not in data and "temperature" not in data
            assert len(json.loads(data)) >= 1
            cfg = dict(
                id="desk",
                rows=[dict(field="temperature"), dict(field="humidity")],
                condition=[
                    "both",
                    ["gte", ["field", "temperature"], 20],
                    ["not", ["gte", ["field", "humidity"], 60]],
                ],
            )
            q("#flowRule").set_input_files(
                dict(
                    name="rule.json",
                    mimeType="application/json",
                    buffer=json.dumps(cfg).encode(),
                )
            )
            expect(q("#expression")).to_contain_text("∧")
            q("#op").select_option("ping")
            click("#automate")
            expect(q("#rule")).to_contain_text("Готово")
            flags["temp"] = 25
            expect(q("#rule")).to_contain_text("Событие Flow")
            page.wait_for_timeout(400)
            assert commands == [dict(ID="desk", Value="ping")]
            click("#automate")
        else:
            expect(q("#signal")).to_contain_text("Кадр")
            if mode == "RC":
                q("#stick").click(position=dict(x=90, y=12))
                assert not commands
                expect(q("#note")).to_contain_text("центра")

                def hold_forward():
                    q('[data-op="F"]').hover()
                    page.mouse.down()
                    expect(q('[data-op="F"]')).to_have_class("on")
                    for _ in range(30):
                        if "F" in commands:
                            break
                        page.wait_for_timeout(50)
                    assert commands[:2] == ["A", "F"], commands

                hold_forward()
                page.mouse.up()
                page.wait_for_timeout(350)
                assert commands[-1] == "S"
                commands.clear()
                hold_forward()
                flags["stream"] = False
                expect(q("#status")).to_contain_text("потеряна")
                page.wait_for_timeout(450)
                assert commands[-1] == "S" and commands.count("S") == 1
                page.mouse.up()
            else:
                expect(q("#signal")).to_contain_text("замкнут")
                click("#switchWindow")
                assert not commands
                click("#release")
                expect(q("#ack")).to_contain_text("ACK")
                assert commands == ["release"]
                flags["stream"] = False
                expect(q("#status")).to_contain_text("Проверьте")
                click('[data-c="left"]')
                assert commands == ["release"]
                flags["stream"] = True
                expect(q("#status")).to_contain_text("подключена")
                flags["permit"] = False
                expect(q("#signal")).to_contain_text("разомкнут")
                click('[data-c="left"]')
                assert commands == ["release"]
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"), mode
        page.close()
    browser.close()
    assert not errors, errors
    print(
        "Camera freshness, neutral stick, KVM permit, MQTT schema and filtered subscription OK"
    )
