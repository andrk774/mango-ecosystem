"""Run with python tests/payments_browser.py. Only a temporary offline Mango Bank."""

import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from contextlib import contextmanager
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

import payment_qr_browser

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def server():
    with tempfile.TemporaryDirectory() as tmp:
        env = {"BANK_HOME": tmp, "PAYMENT_MODE": "offline", "PATH": os.environ["PATH"]}
        if os.name == "nt":
            # Windows needs the system root to load the socket provider.
            env["SystemRoot"] = os.environ["SystemRoot"]
        cmd = [sys.executable, "-X", "utf8"]
        users = dict(
            row.split()
            for row in subprocess.check_output(
                [*cmd, "manage.py", "demo"], cwd=ROOT, env=env, text=True
            ).splitlines()
        )
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        proc = subprocess.Popen(
            [*cmd, "-m", "uvicorn", "main:app", "--port", str(port), "--no-access-log"],
            cwd=ROOT,
            env=env,
        )
        try:
            for _ in range(120):
                if proc.poll() is not None:
                    raise RuntimeError("Test server stopped")
                try:
                    with urllib.request.urlopen(url + "/health", timeout=1) as response:
                        if response.status == 200:
                            break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("Test server did not start")
            yield url, users
        finally:
            proc.terminate()
            proc.wait(timeout=10)


def exercise(page, base, users):
    errors, submitted = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    def track(req):
        path = urlsplit(req.url).path
        if req.method == "POST" and path in ("/api/transfer", "/api/entries", "/api/bills"):
            submitted.append(path)

    page.on("request", track)

    def login(user):
        page.fill("#signin input[name=name]", user)
        page.fill("#signin input[name=password]", users[user])
        page.click("#signin button")
        page.wait_for_selector(".hero")

    def payments():
        page.click("nav [data-act=payments]")
        page.wait_for_selector("#pay-search")

    def close_dialog():
        page.click("dialog [data-act=close]")
        expect(page.locator("dialog[open]")).to_have_count(0)

    def save_template(name):
        page.click("[data-act=paySave]:visible")
        page.fill("dialog input[name=label]", name)
        page.click("#action button[type=submit]")
        expect(page.locator("dialog[open]")).to_have_count(0)

    page.goto(base)
    login("alex")
    state = page.request.get(base + "/api/state").json()
    reminder = "Проверка календаря"
    tomorrow = date.fromisoformat(state["today"]) + timedelta(days=1)
    result = page.request.post(
        base + "/api/plans",
        headers={"X-Mango": "1"},
        data={
            "kind": "obligation",
            "day": tomorrow.isoformat(),
            "title": reminder,
            "amount": 12450,
        },
    )
    assert result.ok, result.status
    payments()
    expect(page.locator(".pay-upcoming")).to_contain_text(reminder)
    expect(page.locator(".pay-rail button")).to_have_count(8)
    expect(page.locator("[data-act=payCategory]")).to_have_count(10)
    page.evaluate("document.fonts.ready")
    for width in (1440, 1280, 1024, 850, 768, 414, 390, 360, 320):
        page.set_viewport_size({"width": width, "height": 860})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth"), width
        if width <= 414:
            assert page.locator(".pay-rail").evaluate("r => r.scrollWidth > r.clientWidth")
        if width in (390, 1440) and os.getenv("BANK_SHOTS"):
            page.screenshot(path=Path(os.environ["BANK_SHOTS"]) / f"payments-{width}.png")

    page.emulate_media(reduced_motion="reduce")
    page.click("[data-act=payNext]")
    expect(page.locator("[data-act=payPrev]")).to_be_enabled()
    assert page.locator(".pay-rail").evaluate("r=>r.scrollLeft") > 60
    page.click("[data-act=payPrev]")
    expect(page.locator("[data-act=payPrev]")).to_be_disabled()
    page.emulate_media(reduced_motion="no-preference")

    for action, title in (
        ("payTariffs", "Тариф"),
        ("payLimits", "Лимит"),
        ("payCalendar", reminder),
    ):
        page.click(f"[data-act={action}]")
        expect(page.locator("dialog[open]")).to_contain_text(title)
        assert page.locator("dialog[open]").evaluate("d => d.scrollWidth<=d.clientWidth+1")
        close_dialog()
    page.set_viewport_size({"width": 390, "height": 860})
    payment_qr_browser.check(page)

    field = page.locator("#pay-search")
    page.click("[data-act=payFind]")
    expect(field).to_be_focused()
    page.locator("[data-act=payCategory]").first.click()
    expect(page.locator("#pay-results [data-act=payService]")).to_have_count(2)
    page.click("[data-act=payClear]")
    expect(page.locator("[data-act=payCategory]")).to_have_count(10)
    field.fill("несуществующий поставщик")
    expect(page.locator("#pay-results")).to_contain_text("Совпадений нет")
    expect(page.locator("[data-act=payService]:visible")).to_have_count(0)
    field.fill("манго мобайл")
    provider = "[data-act=payService][data-id=mango-mobile]"
    saved = page.locator("#pay-saved")
    expect(page.locator(provider)).to_be_visible()
    page.click("[data-act=payFavorite][data-id=mango-mobile]")
    expect(saved.locator(provider)).to_be_visible()
    saved.locator(provider).click()
    page.fill("dialog input[name=amount]", "125,75")
    save_template("Мобильный")
    page.click(".pay-rail [data-act=send]")
    page.fill("#transfer [name=recipient]", "anna")
    page.fill("#transfer [name=amount]", "43,07")
    page.fill("#transfer [name=note]", "Обед")
    save_template("Для Анны")

    # Reload from server. Opening the draft must not execute a transfer or charge.
    page.reload()
    payments()
    expect(saved.locator(provider)).to_be_visible()
    templates = saved.locator("[data-act=payTemplate]")
    expect(templates).to_have_count(2)
    templates.filter(has_text="Мобильный").click()
    price = page.input_value("dialog input[name=amount]")
    assert Decimal(price.replace(",", ".")) == Decimal("125.75")
    close_dialog()
    templates.filter(has_text="Для Анны").click()
    expect(page.locator("#transfer [name=recipient]")).to_have_value("anna")
    expect(page.locator("#transfer [name=note]")).to_have_value("Обед")
    price = page.input_value("#transfer [name=amount]")
    assert Decimal(price.replace(",", ".")) == Decimal("43.07")
    # Preserve the draft on returning to this tab, even when state is reloaded.
    before = page.locator("#transfer").element_handle()
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_function("form => !form.isConnected", arg=before)
    expect(page.locator("#transfer [name=amount]")).to_have_value(price)
    expect(page.locator("#transfer [name=recipient]")).to_have_value("anna")
    expect(page.locator("#transfer [name=note]")).to_have_value("Обед")
    page.click("#transfer .primary")
    expect(page.locator("dialog[open]")).to_contain_text("@anna")
    close_dialog()
    assert not submitted, submitted
    assert page.request.get(base + "/api/state").json()["balance"] == state["balance"]

    # Service confirmation should add one journal entry, without a payment.
    payments()
    templates.filter(has_text="Мобильный").click()
    page.click("#action button[type=submit]")
    expect(page.locator("dialog[open]")).to_contain_text("Комиссия")
    assert not submitted, submitted
    page.click("dialog [data-act=payEdit]")
    page.fill("dialog input[name=amount]", "130,35")
    page.click("#action button[type=submit]")
    expect(page.locator("dialog[open]")).to_contain_text("130,35")
    page.click("#action button[type=submit]")
    expect(page.locator("dialog[open]")).to_contain_text("Расход записан")
    assert submitted == ["/api/entries"], submitted
    recorded = page.request.get(base + "/api/state").json()
    assert recorded["balance"] == state["balance"]
    assert recorded["entries"][0]["amount"] == -13035
    assert recorded["entries"][0]["title"] == "Манго Мобайл"
    close_dialog()
    saved.locator("[data-act=payDelete]").first.click()
    expect(page.locator("dialog[open]")).to_contain_text("Для Анны")
    page.click("#action button[type=submit]")
    expect(templates).to_have_count(1)
    saved.locator("[data-act=payFavorite]").click()
    expect(saved.locator(provider)).to_have_count(0)
    page.reload()
    payments()
    expect(saved.locator(provider)).to_have_count(0)
    expect(templates).to_have_count(1)
    page.click(".pay-rail [data-act=payContacts]")
    page.click("dialog [data-act=send][data-id=anna]")
    expect(page.locator("#transfer [name=recipient]")).to_have_value("anna")
    expect(page.locator("dialog[open]")).to_have_count(0)
    assert submitted == ["/api/entries"]

    page.click("[data-act=logout]")
    login("anna")
    payments()
    expect(saved.locator(provider)).to_have_count(0)
    expect(templates).to_have_count(0)
    expect(page.locator("main")).not_to_contain_text(reminder)
    assert not errors, errors


if __name__ == "__main__":
    with server() as (base, users), sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=os.getenv("BANK_CHROMIUM", shutil.which("chromium")) or None,
            args=["--disable-dev-shm-usage"],
        )
        try:
            page = browser.new_page(locale="ru-RU")
            page.set_default_timeout(5000)
            exercise(page, base, users)
        finally:
            browser.close()
    print("PASS payments: 9 widths, calendar, limits, tariffs, QR, search, saved drafts and isolation")
