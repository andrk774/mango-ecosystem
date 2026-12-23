"""Run with dist/race.cjs and a temporary FPV_SCORES file on loopback."""

import os
import shutil

from playwright.sync_api import expect, sync_playwright

url = "http://127.0.0.1:" + os.getenv("FPV_PORT", "8791") + "/"
errors = []

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )

    def page_at(path="", size=(840, 590)):
        page = browser.new_page(
            viewport={"width": size[0], "height": size[1]}, has_touch=True
        )
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script(
            """
        window.starts = 0;
        window.WebSocket = class extends WebSocket {
            constructor(...args) {
                super(...args);
                this.addEventListener('message', e => {
                    if (JSON.parse(e.data).type === 'start') {
                        window.raceSocket = this;
                        window.starts++;
                    }
                });
            }
            send(data) {
                const m = JSON.parse(data);
                if (m.type === 'input' && window.starts >= 2) window.sticksAfterResume = m.sticks;
                super.send(data);
            }
        };
        """
        )
        page.goto(url + path)
        if not path.startswith("pad"):
            page.wait_for_selector("#fly:enabled")
        return page

    host = page_at()
    click = host.click
    click("[data-act=online]")
    click("#phone")
    host.wait_for_selector("#pairCode")
    code = host.inner_text("#pairCode")
    expect(host.locator("#pair [role=status]")).to_contain_text("Только этот компьютер")
    expect(host.locator("#pair svg[role=img]")).to_be_visible()
    controller = page_at("pad#" + code, (735, 375))
    expect(controller.locator("#status")).to_contain_text("Подключено")
    click("#keepPhone")
    click("#fly")
    position = controller.locator("#right").bounding_box()
    controller.mouse.move(position["x"] + position["width"] / 2, position["y"] + 10)
    controller.mouse.down()
    host.wait_for_function(
        r"document.querySelector('#telemetry').innerText.match(/[1-9]\d* км/)"
    )
    controller.mouse.up()
    click('[data-act="exit"]')
    click("[data-act=online]")
    click("#phone")
    click("#unpair")
    expect(controller.locator("#status")).to_contain_text("Нет связи")
    controller.close()
    print("Phone control and disconnect OK", flush=True)

    click("[data-act=online]")
    host.fill("#nick", "Первый")
    host.fill("#password", "проверка")
    click("#create")
    host.wait_for_selector("#go")
    code = host.locator("#sheet h2").text_content().split()[-1]
    expect(host.locator("#content svg[role=img]")).to_be_visible()
    guest = page_at("#race=" + code, (390, 844))
    expect(guest.locator("#code")).to_have_value(code)
    expect(guest.locator("#rooms")).to_contain_text(code)
    guest.fill("#nick", "Второй")
    guest.click("#join")
    expect(guest.locator("#err")).to_contain_text("пароль")
    guest.fill("#password", "проверка")
    guest.click("#join")
    expect(host.locator("#go")).to_be_enabled()
    guest.reload()
    guest.wait_for_selector("#resumeRoom")
    guest.fill("#nick", "Другой")
    guest.fill("#password", "ошибка")
    guest.click("#join")
    expect(guest.locator("#err")).to_contain_text("пароль")
    expect(guest.locator("#resumeRoom")).to_be_visible()
    guest.click("#resumeRoom")
    expect(guest.locator("#content")).to_contain_text("Второй (вы)")
    print("Invitation, password check and resume OK", flush=True)

    click("#go")
    for page in [host, guest]:
        page.wait_for_selector("#hud:visible")
        page.keyboard.down("KeyS")
    host.evaluate("raceSocket.close()")
    host.wait_for_function("window.sticksAfterResume !== undefined", timeout=12000)
    assert host.evaluate("sticksAfterResume[1]") == -1, "held input lost on reconnect"
    print("Reconnected mid-flight with controls intact", flush=True)
    for page in [host, guest]:
        expect(page.locator("#sheet h2")).to_have_text("Итоги гонки", timeout=40000)
        expect(page.locator("#content")).to_contain_text("Второй")
        page.click('#sheet [data-act="exit"]')
    click("[data-act=online]")
    click("#scores")
    expect(host.locator("#ranking")).to_contain_text("Первый")
    print("Results and leaderboard OK", flush=True)
    browser.close()
    assert not errors, errors
