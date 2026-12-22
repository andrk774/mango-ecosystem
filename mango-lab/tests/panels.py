import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parents[1]
screens = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
screens.mkdir(exist_ok=True, parents=True)
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for name in ("RC", "KVM"):
        requests = []
        page = b.new_page(viewport={"width": 360, "height": 795})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.set_content(
            '<div style="font:36px sans-serif;background:#142b3d;color:#9ddcc9;text-align:center;height:100vh;padding-top:40%">TEST</div>'
        )
        jpeg = page.screenshot(
            type="jpeg", clip={"x": 0, "y": 0, "width": 360, "height": 270}
        )
        page.set_default_timeout(2500)
        html = (
            (root / "common/control.html")
            .read_text()
            .replace("__NAME__", name)
            .replace("__SESSION__", "testing")
        )

        def serve(route):
            r = route.request
            if r.url.endswith("/"):
                route.fulfill(content_type="text/html; charset=utf-8", body=html)
            elif r.headers.get("x-mango") != "testing":
                route.fulfill(status=403)
            elif r.url.endswith("/frame"):
                route.fulfill(content_type="image/jpeg", body=jpeg)
            elif r.url.endswith("/input"):
                requests.append(r.post_data)
                route.fulfill(status=200, body="ok")
            else:
                route.fulfill(status=404)

        page.route("http://127.0.0.1:41122/**", serve)
        page.goto("http://127.0.0.1:41122/")
        expect(page.locator("#status")).to_have_text("Камера подключена")
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if name == "RC":
            page.locator("[data-op=F]").hover()
            page.mouse.down()
            page.wait_for_timeout(460)
            page.mouse.up()
            page.wait_for_timeout(160)
            ops = [s.split(":")[1] for s in requests]
            assert ops[0] == "A" and "F" in ops and ops[-1] == "S", ops
            assert page.locator("#pad").is_hidden()
            stick = page.locator("#stick")
            stick.scroll_into_view_if_needed()
            box = stick.bounding_box()
            page.mouse.move(box["x"] + 70, box["y"] + 70)
            page.mouse.down()
            page.mouse.move(box["x"] + 113, box["y"] + 70)
            page.wait_for_timeout(380)
            page.mouse.up()
            page.wait_for_timeout(80)
            assert any(s.endswith(":R") for s in requests) and requests[-1].endswith(
                ":S"
            ), requests
        else:
            page.locator("[data-c=left]").click()
            page.wait_for_timeout(90)
            page.locator("#type").press("a")
            page.wait_for_timeout(120)
            assert requests == ["1:left", "2:k,97"], requests
            assert page.locator("#drive").is_hidden()
            page.click("#layout")
            page.get_by_role("button", name="й", exact=True).click()
            page.wait_for_timeout(100)
            assert requests[-1].endswith(":k,113"), requests
        page.click("#zoom")
        expect(page.locator("#zoom")).to_have_text("2×")
        page.select_option("#quality", "1")
        page.wait_for_timeout(80)
        assert requests[-1].endswith(":quality1")
        assert not errors, errors
        print(name, "panel · simulated JPEG and controls OK")
        page.close()
    b.close()
