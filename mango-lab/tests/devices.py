"""Run from the project root. Pass the output directory to check packaged artifacts."""

import os
import platform
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
NATIVE = ROOT / "fpv/native"


def artifacts(out):
    html = (ROOT / "Mango-Studio.html").read_bytes()
    notices = (NATIVE / "Mango-Devices-LICENSES.txt").read_bytes()
    linux = (out / "Mango-Studio-linux-x64").read_bytes()
    assert linux.startswith(b"\x7fELF") and html in linux and notices in linux
    arm = (out / "Mango-Studio-linux-arm64").read_bytes()
    assert arm[:4] == b"\x7fELF" and struct.unpack_from("<H", arm, 18)[0] == 183
    mac = (out / "Mango-Studio-macos-arm64").read_bytes()
    assert struct.unpack_from("<II", mac, 0) == (0xFEEDFACF, 0x0100000C)
    for binary in [arm, mac]:
        assert html in binary and notices in binary
    exe = (out / "Mango-Studio.exe").read_bytes()
    assert exe[:2] == b"MZ"
    pe = struct.unpack_from("<I", exe, 60)[0]
    assert exe[pe : pe + 6] == b"PE\0\0\x64\x86"
    assert struct.unpack_from("<H", exe, pe + 24 + 68)[0] == 2  # GUI subsystem
    assert html in exe and notices in exe
    apk = out / "Mango-Studio.apk"
    with zipfile.ZipFile(apk) as package:
        assert package.testzip() is None
        assert package.read("assets/Mango-Studio.html") == html
        assert (
            package.read("assets/files.js")
            == (NATIVE / "android/files.js").read_bytes()
        )
        assert package.read("assets/Mango-Devices-LICENSES.txt") == notices
        assert b"Llab/mango/fpv/FlightActivity;" in package.read("classes.dex")
        assert not any(n.endswith((".p12", ".key", ".jks")) for n in package.namelist())
    if "ANDROID_BUILD_TOOLS" in os.environ:
        tools = Path(os.environ["ANDROID_BUILD_TOOLS"])
        subprocess.run([tools / "apksigner", "verify", apk], check=True)
        data = subprocess.check_output([tools / "aapt", "dump", "badging", apk])
        assert b"uses-permission:" not in data
        assert b"launchable-activity: name='lab.mango.fpv.FlightActivity'" in data
    for sketch, signature in (
        ("MangoTelemetry", b"MANGO-OLED 1"),
        ("MangoGate", b"MANGO-GATE 1"),
    ):
        esp = (out / f"{sketch}-DevKit.bin").read_bytes()
        assert len(esp) == 4 * 1024 * 1024
        assert esp[0x1000] == 0xE9 and esp[0x10000] == 0xE9
        assert esp[0x8000:0x8002] == b"\xaa\x50"
        assert signature in esp
        if sketch == "MangoTelemetry":
            assert b"GATES %u / %u" in esp
    print("Windows x64 GUI, Android DEX, HTML equality and ESP32 flash layout OK")


def serial(page):
    bundle = subprocess.check_output(
        [
            ROOT / "node_modules/.bin/esbuild",
            "fpv/app/telemetry.mjs",
            "--bundle",
            "--global-name=oled",
            "--format=iife",
        ],
        cwd=ROOT,
        text=True,
    )
    page.add_script_tag(content=bundle)
    page.evaluate(
        r"""() => {
      window.sent = [];
      window.closedPorts = 0;
      window.hello = ['MANGO-GATE 1\nOLED ERROR\n'];
      Object.defineProperty(navigator, 'serial', {value: {
        requestPort: async () => {
          const p = window.port = new EventTarget();
          p.open = async ({baudRate}) => { if (baudRate !== 115200) throw Error(); };
          p.close = async () => {
            if (p.writable.locked || p.readable.locked) throw Error('locked port');
            closedPorts++;
          };
          p.readable = new ReadableStream({start(c){
            for(const part of hello) c.enqueue(new TextEncoder().encode(part));
          }});
          p.writable = new WritableStream({write(bytes){
            sent.push(new TextDecoder().decode(bytes));
            return new Promise(resolve => window.drain = resolve);
          }});
          return p;
        }
      }});
      window.publish = () => oled.sendTelemetry([0,3.5,0,0,0,0,1,10,.89,2],1.25,7);
      oled.telemetry();
    }"""
    )
    page.click("#oledConnect")
    expect(page.locator("#oledState")).to_contain_text("не ответил")
    assert page.evaluate("closedPorts") == 1
    assert not page.evaluate("sent")
    page.evaluate(r"hello = ['boot message\r\nMAN','GO-OLED 1\r','\n']")
    page.click("#oledConnect")
    expect(page.locator("#oledState")).to_contain_text("Подключено")
    page.click("#dismiss")
    page.evaluate("publish()")
    page.wait_for_timeout(130)
    page.evaluate("publish()")
    assert page.evaluate("sent") == ["F1,1250,36,35,89,2,7\n"]
    page.evaluate("drain()")
    page.evaluate("publish();publish()")
    assert len(page.evaluate("sent")) == 2
    page.evaluate("drain();port.dispatchEvent(new Event('disconnect'));publish()")
    assert page.evaluate("closedPorts") == 2
    assert len(page.evaluate("sent")) == 2
    print("Web Serial identifier, units, slow writer, disconnection and release OK")


def android_files(page):
    page.add_script_tag(path=NATIVE / "android/files.js")
    page.evaluate(
        """() => {
      const channel = new MessageChannel();
      const peer = channel.port1;
      window.packets = [];
      peer.onmessage = e => {
        packets.push(e.data);
        peer.postMessage(e.data === 'end' ? 'saved' : 'next');
      };
      window.postMessage('mango-files','*',[channel.port2]);
    }"""
    )
    page.evaluate(
        """() => {
      const a = document.createElement('a');
      a.download = 'mango.webm';
      a.href = URL.createObjectURL(new Blob([new Uint8Array(600000).fill(39)]));
      a.click();
    }"""
    )
    page.wait_for_function("packets.at(-1) === 'end'")
    assert page.evaluate("packets[0]") == "open:mango.webm"
    assert page.evaluate("packets.length") == 5
    assert page.evaluate(
        """packets.slice(1,-1).map(s=>atob(s.slice(5))).join('') === "'".repeat(600000)"""
    )
    print("Android download bridge in Chromium, binary chunks OK")


def packaged_flight(browser, out):
    # Use the exact packaged page and Android download hook. Chromium in the
    # CI environment disallows file: navigation, so intercept a synthetic URL.
    with zipfile.ZipFile(out / "Mango-Studio.apk") as apk:
        html = apk.read("assets/Mango-Studio.html")
        script = apk.read("assets/files.js").decode()
    page = browser.new_page(viewport={"width": 1024, "height": 650}, has_touch=True)
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))
    url = "https://appassets.androidplatform.net/Mango-Studio.html"
    page.route(
        "**/*",
        lambda route: (
            route.fulfill(body=html, content_type="text/html")
            if route.request.url == url
            else route.abort()
        ),
    )
    page.goto(url)
    page.evaluate(script)
    page.click("#startFlight")
    page.wait_for_selector("#flightFrame")
    child = page.frame_locator("#flightFrame")
    expect(child.locator("#fly")).to_be_enabled(timeout=30000)
    sim = page.query_selector("#flightFrame").content_frame()
    sim.evaluate(
        r"""() => {
      window.sent = [];
      Object.defineProperty(navigator, 'serial', {value: {requestPort: async () => {
        const port = new EventTarget();
        port.open = port.close = async () => {};
        port.writable = new WritableStream({write(bytes){
          sent.push(new TextDecoder().decode(bytes));
        }});
        port.readable = new ReadableStream({start(c){
          c.enqueue(new TextEncoder().encode('MANGO-OLED 1\n'));
        }});
        return port;
      }}});
    }"""
    )
    sim.wait_for_selector("#fly:enabled")
    sim.click('[data-act="tools"]')
    sim.click('[data-act="telemetry"]')
    sim.click("#oledConnect")
    expect(sim.locator("#oledState")).to_contain_text("Подключено")
    sim.click("#dismiss")
    sim.click("#fly")
    sim.wait_for_function("sent.length > 1")
    frames = sim.evaluate("sent.slice(0,2)")
    for frame in frames:
        fields = frame.strip().split(",")
        assert fields[0] == "F1" and len(fields) == 7
        assert all(field.isdigit() for field in fields[1:])
    assert not errors, errors
    page.close()
    print("Packaged game in Chromium, first simulated OLED frames", frames)


def linux_app(browser, out, arch, prefix=()):
    app = subprocess.Popen(
        [*prefix, out / ("Mango-Studio-linux-" + arch), "-open=false", "-port=0"],
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        base = app.stdout.readline().strip().split()[-1]
        assert base.startswith("http://127.0.0.1:")
        page = browser.new_page()
        page.goto(base)
        expect(page.locator("#studioHome")).to_be_visible()
        page.click("#tabFlow")
        expect(page.locator("#value3")).to_be_visible()
        assert page.request.get(base + "licenses").ok
        assert page.request.get(base + "not-served").status == 404
        assert page.request.post(base + "compile").status == 403
        page.close()
        print("Linux", arch, *prefix, "launcher, browser and static-only routes OK")
    finally:
        app.terminate()
        app.wait(timeout=5)


with tempfile.TemporaryDirectory() as temporary:
    folder = Path(temporary)
    decoder = folder / "decoder"
    subprocess.run(
        [
            "g++",
            "-std=c++17",
            "-Wall",
            "-Wextra",
            "-Werror",
            ROOT / "tests/devices.cpp",
            "-o",
            decoder,
        ],
        check=True,
    )
    subprocess.run([decoder], check=True)
    if len(sys.argv) > 1:
        artifacts(Path(sys.argv[1]))
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.set_default_timeout(7000)
        page.set_content(
            '<dialog id="sheet"><div id="content"></div></dialog><div id="notice"></div>'
        )
        serial(page)
        android_files(page)
        assert not errors, errors
        page.close()
        if len(sys.argv) > 1:
            if sys.platform == "linux":
                if platform.machine() == "x86_64":
                    linux_app(browser, Path(sys.argv[1]), "x64")
                    if shutil.which("qemu-aarch64"):
                        linux_app(
                            browser, Path(sys.argv[1]), "arm64", ("qemu-aarch64",)
                        )
                elif platform.machine() == "aarch64":
                    linux_app(browser, Path(sys.argv[1]), "arm64")
            packaged_flight(browser, Path(sys.argv[1]))
        browser.close()
