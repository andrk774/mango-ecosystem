"""Run Chromium on a disposable instance, no external endpoints."""

import sys
import subprocess
import os
import tempfile
import socket
import time
import secrets
from pathlib import Path
import urllib.request
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
shots = Path(os.getenv("SHOTS", root / "var/shots"))
shots.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory() as tmp:
    env = dict(WORKSPACE_HOME=tmp, PATH=os.environ["PATH"], PYTHONUNBUFFERED="1")

    def worker_once():
        subprocess.run(
            [sys.executable, "worker.py", "--once"],
            env={**os.environ, **env, "WORKSPACE_CLOUD": "0"},
            cwd=root,
            check=True,
            timeout=45,
        )

    sandbox = os.getenv("RUN_SANDBOX") == "1"
    pw = secrets.token_urlsafe(22)
    for name in ["maria", "nikita"]:
        subprocess.run(
            [sys.executable, "manage.py", "user", name, "--stdin"],
            input=pw,
            text=True,
            env=env,
            cwd=root,
            check=True,
        )
    if sandbox:
        worker_once()
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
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
        cwd=root,
        env=env,
    )
    try:
        for _ in range(80):
            try:
                if urllib.request.urlopen(url + "/health").status == 200:
                    break
            except OSError:
                time.sleep(0.15)
        with sync_playwright() as d:
            browser = d.chromium.launch(executable_path="/usr/bin/chromium")
            page = browser.new_page(
                locale="ru-RU", viewport=dict(width=1440, height=940)
            )
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.set_default_timeout(6000)

            def act(name, id=None):
                page.locator(
                    f'[data-a="{name}"]'
                    + (f'[data-id="{id}"]' if id else "")
                    + ":visible"
                ).last.click()

            def submit():
                page.click("#dialogForm [type=submit]")
                page.wait_for_selector("dialog", state="hidden")

            def snap(name):
                page.evaluate("document.fonts.ready")
                page.wait_for_timeout(250)
                page.screenshot(path=shots / (name + ".png"))

            try:
                page.goto(url)
                page.wait_for_selector("#login")
                snap("login")
                page.fill("#login [name=name]", "maria")
                page.fill("#login [name=password]", pw)
                page.click("#login button")
                page.wait_for_selector(".empty")
                act("new")
                page.fill("[name=title]", "Умный дом")
                submit()
                page.wait_for_selector("#code")
                snap("editor")
                act("tool", "review")
                page.wait_for_selector('dialog pre:has-text("greet")')
                act("close")
                page.fill("#ask textarea", "Какие функции есть в файле?")
                page.click("#ask button")
                page.wait_for_selector('#chat .bubble:has-text("greet")')
                if sandbox:
                    page.once("dialog", lambda confirm: confirm.accept())
                    page.fill("#run input", "python main.py")
                    page.click("#run button")
                    page.wait_for_selector('#console:has-text("python main.py")')
                    worker_once()
                    page.wait_for_selector(
                        '#console:has-text("Привет, Mango!")', timeout=18000
                    )
                    snap("terminal")
                act("usage")
                page.wait_for_selector('dialog:has-text("Облачные запросы")')
                act("close")
                text = page.input_value("#code").replace("Привет", "Здравствуй")
                page.fill("#code", text)
                act("save")
                page.wait_for_selector('.minor:has-text("Версия 2")')
                act("versions")
                act("compare", "1")
                page.wait_for_selector("pre.diff")
                snap("history")
                submit()
                page.wait_for_selector('.minor:has-text("Версия 3")')
                assert "Здравствуй" not in page.input_value("#code")
                act("members")
                page.fill("#dialogForm [name=name]", "nikita")
                page.click("#dialogForm button[type=submit]")
                page.wait_for_selector('.entry:has-text("nikita")')
                snap("members")
                act("close")
                act("file", "settings.json")
                act("tool", "json")
                page.wait_for_selector("pre.diff")
                submit()
                page.wait_for_selector('.minor:has-text("Версия 4")')
                act("file", "main.py")
                with page.expect_download() as dl:
                    act("export")
                assert dl.value.suggested_filename.endswith("v4.zip")
                act("new")
                page.fill("[name=title]", "Мой проект")
                submit()
                page.wait_for_selector('h1:has-text("Мой проект")')
                assert not page.locator(".bubble").count()
                for w in (320, 360, 390, 430, 710, 768, 820, 1024, 1280, 1440):
                    page.set_viewport_size(dict(width=w, height=844))
                    assert page.evaluate(
                        'document.documentElement.scrollWidth<=innerWidth && document.querySelector(".center").scrollWidth<=innerWidth'
                    ), w
                page.set_viewport_size(dict(width=390, height=844))
                snap("mobile")
                act("tab", "chat")
                page.wait_for_selector("#ask:visible")
                snap("mobile-chat")
                act("menu")
                act("logout")
                page.wait_for_selector("#login")
                assert not errors, errors
                print(
                    "PASS sign in, two projects, editor, permissions, assistant, tools, version restore, ZIP, logout, 10 widths"
                )
            except Exception:
                print(errors)
                snap("error")
                print(page.locator("body").inner_text()[-500:])
                raise
    finally:
        proc.terminate()
        proc.wait(timeout=10)
