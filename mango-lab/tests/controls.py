"""Control panel integration. Run against node dist/race.cjs on loopback."""
import os
import shutil

from playwright.sync_api import expect, sync_playwright

url = "http://127.0.0.1:" + os.getenv("FPV_PORT", "8791") + "/"
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(
        executable_path=shutil.which("chromium"),
        args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
    )
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script("""
        window.pulses = [];
        window.axes = [0, 0, 0, 0, 0, 0];
        window.pad = {connected:true, id:"Mock HID", axes,
          vibrationActuator:{playEffect:(type,payload)=>pulses.push([type,payload])}};
        Object.defineProperty(navigator,'getGamepads',{value:()=>[pad]});
        window.tilt = (beta,gamma) => window.dispatchEvent(new DeviceOrientationEvent(
            'deviceorientation',{beta,gamma,alpha:0}));
        DeviceOrientationEvent.requestPermission = async () => "granted";
    """)
    page.goto(url)
    click = page.click
    field = page.locator

    def settings():
        page.wait_for_selector("#fly:enabled")
        click('[data-act="settings"]')

    def move(axis, value):
        page.evaluate(f"axes[{axis}]={value}")
        page.wait_for_timeout(160)

    settings()
    page.check("#touch")
    page.check("#padOn")
    move(1, -1)
    expect(field("#ch1")).to_have_text("100%")
    move(1, 0)
    page.check("#coach")
    page.check("#rumble")
    click("#vibrate")
    assert page.evaluate("pulses[0][0]") == "dual-rumble"
    page.check("#gyro")
    page.evaluate("tilt(5,5);tilt(5,33)")
    expect(field("#gyroInfo")).to_contain_text("100%")
    click("#wizard")
    for index, (axis, sign) in enumerate([(4, -1), (3, 1), (2, 1), (0, -1)]):
        expect(field("#wizardStep")).to_contain_text(f"{index+1}/4")
        move(axis, sign)
        expect(field("#wizardStep")).to_contain_text("обратную")
        move(axis, -sign)
        expect(field("#wizardStep")).to_contain_text("центр")
        move(axis, 0)
    expect(field("#wizardStep")).to_contain_text("Готово")
    expect(field("#ax0")).to_have_value("4")
    expect(field("#inv0")).to_be_checked()
    move(4, -1)
    page.fill("#sensitivity", "70")
    page.fill("#expo", "50")
    expect(field("#ch0")).to_have_text("70%")
    click("#save")
    assert page.evaluate("localStorage.getItem('fpv1.coach')") == "true"
    page.reload()
    settings()
    expect(field("#ax0")).to_have_value("4")
    expect(field("#expo")).to_have_value("50")
    page.evaluate("pad.id='RadioMaster TX16S'")
    expect(field("#layout")).to_have_value("radio")
    expect(field("#ax0")).to_have_value("3")
    page.select_option("#layout", "taer")
    expect(field("#ax1")).to_have_value("0")
    click("#save")
    settings()
    expect(field("#layout")).to_have_value("taer")
    for name, layout in [("Xbox", "xbox"), ("DualSense", "ps"), ("Mock HID", "custom")]:
        page.evaluate("id => pad.id = id", name)
        expect(field("#layout")).to_have_value(layout)
    expect(field("#ax0")).to_have_value("4")
    page.uncheck("#gyro")
    page.evaluate("DeviceOrientationEvent.requestPermission = async () => 'denied'")
    field("#gyro").click()
    expect(field("#gyroInfo")).to_contain_text("недоступен")
    expect(field("#gyro")).not_to_be_checked()
    browser.close()
    assert not errors, errors
    print("Calibration, profiles, response curve, rumble and tilt permission OK")
