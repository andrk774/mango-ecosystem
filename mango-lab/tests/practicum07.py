"""Offline integration with no USB, network broker or physical actuators."""

from pathlib import Path
import shutil
import sys

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "mqtt"))
from device import DeviceCommands

device = DeviceCommands()
received = []


def report(topic, data):
    received.append((topic, data))


wire = b"v1 0123456789abcdef01234567 1800000005 "
device.receive(wire + b"on", 1800000001, report)
device.receive(wire + b"on", 1800000002, report)
assert received[-1] == received[-2] and len(received) == 3
device.receive(wire + b"off", 1800000006, report)
assert received[-1][1].endswith("expired") and device.state == "on"
device.receive(b"off", 1800000006, report)
assert device.state == "on"
print("Demo device expiry and idempotent receipt OK", flush=True)

with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    errors = []

    def tab():
        p = browser.new_page(viewport={"width": 1050, "height": 820})
        p.set_default_timeout(8000)
        p.on("pageerror", lambda e: errors.append(str(e)))
        return p

    p = tab()
    url = "https://offline.invalid/"
    p.route(
        url + "**",
        lambda r: (
            r.fulfill(path=root / "Mango-Studio.html", content_type="text/html")
            if r.request.url == url
            else r.abort()
        ),
    )
    p.goto(url)
    click, q, run = p.click, p.locator, p.evaluate

    def close():
        click("#modal form button")

    def expand():
        run("document.querySelectorAll('#modal details').forEach(d=>d.open=true)")

    p.on("dialog", lambda d: d.accept())
    click("#tabRobot")
    click("#mechanics07")
    expect(q("#stats07")).to_contain_text("Потеря")
    p.fill("#cable07", "35")
    expect(q("#stats07")).to_contain_text("Красный")
    expand()
    click("#step07")
    q("#wireL").select_option("IN1")
    q("#wireR").select_option("IN2")
    click("#fix07")
    expect(q("#wires07")).to_contain_text("✓")
    close()
    click("#tabRetro")
    click("#sprite07")
    expand()
    q("#paint07").click(position=dict(x=10, y=10))
    click("#spriteAdd")
    p.fill("#frameTime", "450")
    p.locator("#frameTime").blur()
    expect(q("#spriteTime")).to_contain_text("950")
    p.fill("#labels07", "Menu=Ё")
    expect(q("#coverage07")).to_contain_text("Menu=Ё → Ё")
    with p.expect_download() as f:
        click("#spriteC")
    assert "ms %= 950" in f.value.path().read_text()
    q("#detached07").check()
    q("#tiles07").click(position=dict(x=20, y=20))
    expect(q("#tileRefs07")).to_contain_text("◇")
    close()
    click("#post07")
    click("#dispatch07")
    click("#branch2")
    click("#dispatch07")
    expect(q("#mailResult")).to_contain_text("✓ 2 / 2")
    close()
    click("#gridGame")
    q("#mazeLength").select_option(label="24–24")
    click("#mazeGenerate")
    expect(q("#mazeScore")).to_contain_text("min 24")
    close()
    click("#tabRobot")
    click("#mazeBot07")
    click("#compare3d")
    expect(q("#stats3d")).to_contain_text("BFS 24")
    p.fill("#width07", "21")
    expect(q("#go3d")).to_be_disabled()
    close()
    click("#tabDesign")
    click("#caseEditor")
    expand()
    p.fill("#mkCable", "4")
    expect(q("#cableDiagram")).to_be_visible()
    p.fill("#mkTool", "25")
    expect(q("#mount07")).to_contain_text("⚠")
    q("#enableUSB").check()
    q("#mark07").check()
    with p.expect_download() as f:
        click("#baseSTL")
    assert f.value.path().stat().st_size > 100
    expect(q("#printResult07")).to_contain_text("✓ STL")
    close()
    click("#tabKVM")
    click("#trainingCamera07")
    q("#switchA").press("ArrowRight")
    expect(q("#keepSwitches07")).to_be_disabled()
    q("#switchA").press("KeyA")
    click("#keepSwitches07")
    p.keyboard.press("a")
    expect(q("#switchesStatus")).to_contain_text("228")
    with p.expect_download() as f:
        click("#masked07")
    assert f.value.path().read_bytes().startswith(b"\x89PNG")
    assert (
        run(
            "document.querySelector('#feed07').getContext('2d').getImageData(40,40,1,1).data.join()"
        )
        == "0,0,0,255"
    )
    close()
    print(
        "Studio · wheels, wiring, Retro, maze transfer, CAD and masked frame OK",
        flush=True,
    )
    image = p.screenshot(type="jpeg")
    p.close()
    panel = (root / "common/control.html").read_text().replace("__NAME__", "KVM")
    events = []
    state = {"active": None, "n": 0}

    def mock(route):
        request = route.request
        who = request.headers.get("x-mango")
        path = request.url[len(url) :]
        if path in ("first", "second"):
            return route.fulfill(
                content_type="text/html; charset=utf-8",
                body=panel.replace("__SESSION__", path),
            )
        if path == "frame":
            state["n"] += 1
            role = (
                "ready"
                if state["active"] is None
                else "owner" if state["active"] == who else "observer"
            )
            return route.fulfill(
                content_type="image/jpeg",
                body=image,
                headers={"X-Mango-Frame": str(state["n"]), "X-Mango-Role": role},
            )
        if path == "claim" and state["active"] is None:
            state["active"] = who
            return route.fulfill(body="a" * 24)
        if state["active"] == who and request.headers.get("x-mango-input") == "a" * 24:
            if path == "input":
                events.append(who)
                return route.fulfill(body="ok")
            if path == "release":
                state["active"] = None
                return route.fulfill(status=204)
        route.fulfill(status=403)

    a, b = tab(), tab()
    for page, name in [(a, "first"), (b, "second")]:
        page.route(url + "**", mock)
        page.goto(url + name)
        expect(page.locator("#claim")).to_be_enabled()
    a.click("#claim")
    expect(b.locator("#claim")).to_be_disabled()
    expect(b.locator("#keyboard")).to_be_hidden()
    a.click("[data-c=left]")
    expect(a.locator("#ack")).to_contain_text("ACK")
    assert events == ["first"]
    assert (
        b.evaluate(
            "fetch('/input',{method:'POST',headers:{'X-Mango':'second'},body:'1:left'}).then(r=>r.status)"
        )
        == 403
    )
    a.click("#yield")
    expect(b.locator("#claim")).to_be_enabled()
    b.click("#claim")
    b.click("[data-c=right]")
    expect(b.locator("#ack")).to_contain_text("ACK")
    assert events == ["first", "second"]
    b.evaluate("window.dispatchEvent(new Event('blur'))")
    expect(a.locator("#claim")).to_be_enabled()
    a.close()
    b.close()
    print("Two independent camera clients, observer refusal and handoff OK", flush=True)
    p = tab()
    panel = (root / "mqtt/panel.html").read_text()
    p.route(
        url + "**",
        lambda route: (
            route.fulfill(content_type="text/html; charset=utf-8", body=panel)
            if route.request.url == url
            else route.fulfill(json=[])
        ),
    )
    p.goto(url)
    assert p.evaluate("cycle07('desk','lamp','lamp>desk')") == "desk → lamp → desk"
    assert p.evaluate("tariff07(1350,60,1000,6,3)") == [
        dict(n=30, sum=3),
        dict(n=30, sum=1.5),
    ]
    assert p.evaluate(
        """() => {
      const r={field:'x',level:12,from:0,to:24,days:['2026-01-01'],last:-Infinity,hold:10};
      const values=[1,15,1,16,1,18];
      return !allowed07(r,new Date(2026,0,1))&&allowed07(r,new Date(2026,0,2))&&
        values.filter((x,i)=>trigger07(r,{x},new Date(2026,0,2,10,0,i*3).getTime())).length===2;
    }"""
    )
    p.click("summary")
    expect(p.locator("#waiting07")).to_contain_text("ожидание")
    p.locator("#demands07 input").first.uncheck()
    expect(p.locator("#waiting07")).not_to_contain_text("ожидание")
    browser.close()
    assert not errors, errors
    print("Panel · rules, exceptions, tariff split and load queue OK")
