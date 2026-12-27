"""Isolated local browser tests. No payment credentials or live redirects."""

import os
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import pilot_browser
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
shots = Path(os.getenv("BANK_SHOTS", ROOT / "var" / "shots"))
shots.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    env = {"BANK_HOME": tmp, "PATH": os.environ["PATH"], "PAYMENT_MODE": "offline"}
    if os.name == "nt":
        env["SystemRoot"] = os.environ["SystemRoot"]
    users = dict(
        x.split()
        for x in subprocess.check_output(
            [sys.executable, "manage.py", "demo"], cwd=ROOT, text=True, env=env
        ).splitlines()
    )
    for role in ["hr", "ops", "lead", "manager"]:
        subprocess.check_call(
            [sys.executable, "manage.py", "grant", "alex", role], cwd=ROOT, env=env
        )
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    base = f"http://127.0.0.1:{port}"
    proc = subprocess.Popen(
        [
            sys.executable,
            "-m",
            "uvicorn",
            "main:app",
            "--port",
            str(port),
            "--no-access-log",
        ],
        cwd=ROOT,
        env=env,
    )
    try:
        for _ in range(120):
            try:
                if urllib.request.urlopen(base + "/health").status == 200:
                    break
            except OSError:
                time.sleep(0.1)
        with sync_playwright() as w:
            browser = w.chromium.launch(
                executable_path=os.getenv("BANK_CHROMIUM", "/usr/bin/chromium") or None,
                args=["--disable-dev-shm-usage"],
            )
            page = browser.new_page(
                viewport={"width": 1440, "height": 1024}, locale="ru-RU"
            )
            page.set_default_timeout(5000)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))

            def shot(name):
                page.evaluate("document.fonts.ready")
                page.wait_for_timeout(150)
                page.evaluate(
                    "document.querySelector('#toast')?.setAttribute('hidden','')"
                )
                page.screenshot(path=shots / (name + ".png"))

            def act(a):
                page.locator(f'[data-act="{a}"]:visible').last.click()

            def fill(name, value):
                page.locator(f'input[name="{name}"]:visible').last.fill(value)

            def submit():
                page.click("dialog button[type=submit]")

            def done():
                page.wait_for_selector("dialog", state="hidden")

            def fit():
                assert page.evaluate(
                    "document.documentElement.scrollWidth<=innerWidth"
                ), page.viewport_size

            def resize(width):
                page.set_viewport_size({"width": width, "height": 916})

            try:
                page.goto(base)
                page.wait_for_selector("#signin")
                pilot_browser.read_page(page, ["Логин", "Пароль", "Войти"])
                shot("login")
                page.focus("input[name=name]")
                page.keyboard.type("alex")
                page.keyboard.press("Tab")
                page.keyboard.type(users["alex"])
                page.keyboard.press("Enter")
                page.wait_for_selector(".hero")
                shot("desktop")
                pilot_browser.exercise(page, act, fill, submit, done, fit, resize, shot)
                if os.getenv("BANK_ONLY_PILOT"):
                    sys.exit(0)
                for width in [320, 360, 390, 414, 768, 850, 920, 1024, 1280, 1440]:
                    resize(width)
                    fit()
                    if width == 390:
                        shot("mobile")
                act("card")
                submit()
                done()
                page.wait_for_selector(".hero:has-text('Заморожена')")
                act("card")
                submit()
                done()
                page.click('nav [data-act="payments"]')
                page.click('.pay-rail [data-act="send"]')
                fill("recipient", "anna")
                fill("amount", "105,45")
                page.click("#transfer button")
                page.wait_for_selector("dialog:has-text('Анна')")
                submit()
                done()
                page.wait_for_selector(".entry:has-text('@anna')")
                page.click('nav [data-act="budget"]')
                act("add")
                fill("amount", "1820")
                fill("title", "Обед")
                fill("category", "Кафе")
                submit()
                done()
                act("budgetEdit")
                fill("category", "Кафе")
                fill("amount", "5000")
                submit()
                done()
                day = page.locator(".period input").input_value() + "-01"
                raw = (
                    "date;description;amount;category\n"
                    + day
                    + ";Зарплата;125000;Зарплата\n"
                    + day
                    + ";Ужин;-600;Кафе\n"
                    + day
                    + ";Супермаркет;-8540;Продукты\n"
                )
                act("upload")
                page.set_input_files(
                    "input[type=file]",
                    {
                        "name": "sample.csv",
                        "mimeType": "text/csv",
                        "buffer": raw.encode(),
                    },
                )
                submit()
                page.wait_for_selector("dialog:has-text('Проверка выписки')")
                submit()
                done()
                page.wait_for_selector(".entry:has-text('Супермаркет')")
                shot("budget")
                resize(360)
                fit()
                with page.expect_download() as d:
                    page.click(".csv a")
                assert "Ужин" in d.value.path().read_text()
                act("remove")
                submit()
                done()
                page.click('nav [data-act="bills"]')
                act("issue")
                fill("title", "Тестовый заказ")
                fill("amount", "1000")
                submit()
                page.wait_for_selector("dialog:has-text('Проверьте счёт')")
                submit()
                page.wait_for_selector("[data-act=paid]")
                act("paid")
                page.wait_for_selector("dialog:has-text('Оплачен')")
                act("close")
                fit()
                resize(1280)
                shot("payments")

                def tab(tab):
                    page.locator(f'[data-act=desk][data-id="{tab}"]').first.click()
                    page.wait_for_selector(f'.subtabs .primary[data-id="{tab}"]')
                    fit()

                act("desk")
                page.wait_for_selector(".subtabs")
                tab("store")
                shot("shop")
                tab("help")
                act("ticket")
                page.locator("textarea").fill("Вопрос по настройке")
                submit()
                page.wait_for_selector("dialog:has-text('Вопрос по настройке')")
                page.click("dialog summary")
                act("document")
                page.locator("textarea").fill("Пример заявления")
                submit()
                page.wait_for_selector("dialog:has-text('Проверьте документ')")
                submit()
                page.wait_for_selector("dialog:has-text('Заявление · v1')")
                act("end")
                done()
                page.wait_for_selector("text=Закрыто")
                tab("career")
                act("postJob")
                fill("role", "Специалист поддержки")
                fill("team", "Mango Bank")
                fill("city", "Москва")
                submit()
                done()
                page.wait_for_selector("text=Специалист поддержки", state="visible")
                shot("career")
                tab("agenda")
                act("meet")
                submit()
                done()
                page.wait_for_selector("[data-act=cancelSlot]")
                act("cancelSlot")
                page.wait_for_selector("[data-act=cancelSlot]", state="detached")
                tab("school")
                page.locator("[data-act=lesson][data-id=budget]").click()
                submit()
                done()
                page.wait_for_selector("text=Пройдено")
                tab("ops")
                shot("operations")
                for width in [320, 360, 390, 720, 820, 1280]:
                    resize(width)
                    for name in [
                        "store",
                        "career",
                        "ops",
                        "security",
                        "agenda",
                        "school",
                        "help",
                    ]:
                        tab(name)
                        if width == 390 and name == "school":
                            shot("academy")
                tab("security")
                act("consent")
                page.wait_for_selector("text=Отключить и удалить отметки")
                page.click('nav [data-act="budget"]')
                act("report")
                page.wait_for_selector("dialog:has-text('Прогноз')")
                act("close")
                act("add")
                fill("title", "такси")
                act("suggest")
                page.wait_for_selector("#suggestion:has-text('словарю')")
                assert page.locator("input[name=category]").input_value() == "Транспорт"
                act("close")
                # A CSS pixel at 200% page zoom takes twice the physical space.
                resize(640)
                page.click('nav [data-act="bills"]')
                page.locator("[data-act=issue]").focus()
                page.keyboard.press("Enter")
                page.wait_for_selector("dialog input[name=title]")
                page.keyboard.press("Tab")
                page.keyboard.type("Keyboard")
                page.keyboard.press("Tab")
                page.keyboard.type("10")
                page.keyboard.press("Enter")
                page.wait_for_selector("dialog:has-text('Проверьте счёт')")
                page.keyboard.press("Tab")
                page.keyboard.press("Enter")
                page.wait_for_selector("dialog [data-act=paid]")
                assert "Keyboard" in page.locator("dialog").inner_text()
                act("close")
                fit()
                # The redirect and query string cannot substitute for a server-side result.
                resize(360)
                for status, message in [
                    ("pending", "Не платите повторно"),
                    ("paid", "Оплата подтверждена"),
                ]:
                    page.evaluate(
                        """async status => {
                        const bills = (await (await fetch('/api/state')).json()).bills;
                        sessionStorage.setItem('mango.return',bills.find(b=>b.status===status).id);
                    }""",
                        status,
                    )
                    page.goto(base + "/return?paid=true")
                    page.wait_for_selector("main p:has-text('" + message + "')")
                    assert (
                        page.evaluate("sessionStorage.getItem('mango.return')") is None
                    )
                    fit()
                    page.goto(base)
                    page.wait_for_selector(".hero")
                pilot_browser.preview04(page, base, act, fill, submit, resize, shot)
                pilot_browser.preview041(
                    page, base, users, act, fill, submit, resize, shot
                )
                pilot_browser.preview05(page,act,fill,submit,resize,shot)
                act("logout")
                page.wait_for_selector("#signin")
                assert not errors, errors
                print(
                    "PASS Chromium login, 10 widths, freeze/unfreeze, transfer, budget, import, export, deletion, invoice, support, document, HR, reservation, training, ops, privacy, keyboard, return, logout"
                )
            except Exception:
                print(errors)
                shot("error")
                raise
            finally:
                browser.close()
    finally:
        proc.terminate()
        proc.wait(10)
