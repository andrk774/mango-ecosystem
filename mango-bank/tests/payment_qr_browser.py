"""Offline QR tests for payments_browser.py. No physical camera or transaction."""

from playwright.sync_api import expect


def check(page):
    def start():
        page.wait_for_selector("#pay-search")
        page.locator("[data-act=payScan]").first.click()
        expect(page.locator("dialog[open] .pay-qr")).to_be_visible()

    def draft(amount):
        expect(page.locator("dialog[open]")).to_have_count(0)
        expect(page.locator("#transfer [name=recipient]")).to_have_value("anna")
        value = page.locator("#transfer [name=amount]").input_value()
        assert value.replace(",", ".") == amount, value
        page.click("nav [data-act=payments]")
        page.wait_for_selector("#pay-search")

    page.wait_for_selector("#pay-search")
    page.click(".pay-rail [data-act=payRequest]")
    page.fill("dialog input[name=amount]", "42,05")
    page.click("#action button[type=submit]")
    code = page.locator("dialog[open] .pay-qr-code")
    expect(code).to_be_visible()
    assert code.evaluate(
        """async canvas => {
            const {decode} = await import("/static/vendor/qr-codec.js");
            const ctx = canvas.getContext("2d");
            return decode(ctx.getImageData(0, 0, canvas.width, canvas.height));
        }"""
    ) == "mango:transfer?to=alex&amount=42.05"
    page.keyboard.press("Escape")

    start()
    page.click(".pay-qr summary")
    for bad in (
        "https://example.org",
        "mango:transfer?to=anna&amount=0",
        "mango:transfer?to=anna&amount=1000000.01",
        "mango:transfer?to=anna&amount=5.123",
        "mango:transfer?to=anna&to=alex",
        "mango:transfer?to=anna&amount=1&next=anything",
    ):
        page.fill(".pay-qr input[name=code]", bad)
        page.click(".pay-qr [type=submit]")
        expect(page.locator("dialog[open] [role=alert]")).not_to_be_empty()
    page.fill(".pay-qr input[name=code]", "mango:transfer?to=anna")
    page.click(".pay-qr [type=submit]")
    draft("")

    # The 42.05 pattern for Anna exposed a decoder issue with scaled screenshots.
    # Capture the rendered fixture, including CSS scaling, rather than raw pixels.
    page.evaluate(
        """async () => {
          const canvas = document.createElement("canvas");
          canvas.id = "test-qr";
          await renderPaymentQr(canvas, { to: "anna", amount: "42,05" });
          document.body.prepend(canvas);
        }"""
    )
    qr = page.locator("#test-qr").screenshot()
    page.locator("#test-qr").evaluate("canvas => canvas.remove()")
    start()
    upload = page.locator(".pay-qr input[type=file]")
    upload.set_input_files({"name": "bad.png", "mimeType": "image/png", "buffer": b"abc"})
    expect(page.locator("dialog[open] [role=alert]")).to_contain_text("прочитать")
    upload.set_input_files(
        {"name": "qr.png", "mimeType": "image/png", "buffer": qr}
    )
    draft("42.05")

    # Model a denied permission and an active video stream from a blank canvas.
    page.evaluate(
        """() => {
          navigator.mediaDevices.getUserMedia = async () => {
            throw new DOMException("Denied", "NotAllowedError");
          };
        }"""
    )
    try:
        start()
        page.click(".pay-qr button.primary")
        expect(page.locator("dialog[open] [role=alert]")).to_contain_text("разрешение")
        page.evaluate(
            """() => {
              navigator.mediaDevices.getUserMedia = async () => {
                const canvas = document.createElement('canvas');
                window.testTrack = canvas.captureStream(5).getVideoTracks()[0];
                return new MediaStream([window.testTrack]);
              };
            }"""
        )
        page.click(".pay-qr button.primary")
        page.wait_for_function("window.testTrack?.readyState === 'live'")
        page.keyboard.press("Escape")
        page.wait_for_function("window.testTrack.readyState === 'ended'")
    finally:
        page.evaluate(
            """() => {
              delete navigator.mediaDevices.getUserMedia;
              window.testTrack?.stop();
              delete window.testTrack;
            }"""
        )
    expect(page.locator("dialog[open]")).to_have_count(0)
    page.wait_for_selector("#pay-search")
