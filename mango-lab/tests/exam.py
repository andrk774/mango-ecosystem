"""Fly the exam with a scripted pilot in a temporary in-memory bundle."""

import shutil
import subprocess
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

html = (
    Path("fpv/shell.html")
    .read_text()
    .replace("/*STYLE*/", Path("fpv/style.css").read_text())
)
game = Path("fpv/app/game.mjs").read_text()
# Use the same physics, grading and dialog as in the app. Only accelerate the inputs.
inject = """
window.flyExam = () => {
  newTask("exam");
  const f = flight;
  const steer = (d, v) => clamp(0.5 * d - 0.52 * v, -1, 1);
  while (!f.end && f.t < 61) {
    const g = f.gates[f.index];
    const u = [
      0, clamp((g.y - f.pos.y) * .55, -1, 1),
      steer(g.x + 1.55 * g.dx - f.pos.x, f.vel.x),
      steer(f.pos.z - g.z - 1.55 * g.dz, -f.vel.z),
    ];
    f.step(u);
    assessment.step(f, u, stepSize);
  }
  elapsed = f.t;
  finish(f.end);
};
"""
script = subprocess.check_output(
    [
        "../../node_modules/.bin/esbuild",
        "--bundle",
        "--minify",
        "--target=es2022",
        "--loader=js",
    ],
    input=(game + inject).encode(),
    cwd="fpv/app",
).decode()
html = html.replace("/*SCRIPT*/", script.replace("</script", "<\\/script"))
with sync_playwright() as pw:
    browser = pw.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = browser.new_page(accept_downloads=True)
    page.set_default_timeout(20000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(
        "http://localhost:18906/**",
        lambda route: (
            route.fulfill(body=html, content_type="text/html")
            if route.request.resource_type == "document"
            else route.fulfill(status=404)
        ),
    )
    page.goto("http://localhost:18906/")
    page.wait_for_selector("#fly:enabled")
    page.evaluate("flyExam()")
    assert page.evaluate("!!localStorage.getItem('fpv1.diploma')")
    with page.expect_download() as cert:
        page.get_by_text("Мой сертификат").click()
    assert cert.value.suggested_filename == "Mango-Academy.txt"
    result = page.evaluate("JSON.parse(localStorage.getItem('fpv1.diploma'))")
    assert "Плавность" in result and result in cert.value.path().read_text()
    page.click("#dismiss")
    expect(page.locator("#home")).to_be_visible()
    assert not errors, errors
    print("Exam, certificate download and return to home OK")
    browser.close()
