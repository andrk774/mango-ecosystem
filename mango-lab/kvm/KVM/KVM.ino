#define MANGO_KVM
#include "USB.h"
#include "USBHIDKeyboard.h"
#include "USBHIDMouse.h"
#include "Screen.h"
#include "Camera.h"
USBHIDKeyboard keyboard;
USBHIDMouse mouse;
constexpr int PERMIT = 2; // switch to ground, disconnected = disabled
static bool enabled() { return digitalRead(PERMIT) == LOW; }
static bool input(String s) {
    static uint32_t prev;
    if (s == "release") {
        keyboard.releaseAll();
        return true;
    }
    if (!enabled() || millis() - prev < 18)
        return false;
    prev = millis();
    if (s == "left")
        mouse.click(MOUSE_LEFT);
    else if (s == "right")
        mouse.click(MOUSE_RIGHT);
    else if (s == "scrollup")
        mouse.move(0, 0, 1);
    else if (s == "scrolldown")
        mouse.move(0, 0, -1);
    else if (s.startsWith("m,")) {
        int a, b;
        char tail;
        if (sscanf(s.c_str(), "m,%d,%d%c", &a, &b, &tail) != 2 || a > 75 || a < -75 || b > 75 ||
            b < -75)
            return false;
        mouse.move(a, b);
    } else if (s == "switch-window") {
        keyboard.press(KEY_LEFT_ALT);
        if (enabled())
            keyboard.write(KEY_TAB);
        keyboard.releaseAll();
    } else if (s.startsWith("k,")) {
        String code = s.substring(2);
        int k = code.toInt();
        if (String(k) != code || !((k >= 32 && k <= 126) || k == 8 || k == 13))
            return false;
        keyboard.write(k == 8 ? KEY_BACKSPACE : k == 13 ? KEY_RETURN : k);
        keyboard.releaseAll();
    } else
        return false;
    return true;
}
void setup() {
    pinMode(PERMIT, INPUT_PULLUP);
    Serial.begin(115200);
    if (!initCamera()) {
        Serial.println("No camera / PSRAM");
        return;
    }
    keyboard.begin();
    mouse.begin();
    USB.begin();
    serve("Mango-KVM", enabled, []() { keyboard.releaseAll(); }, input);
}
void loop() {
    static bool wasEnabled;
    bool on = enabled();
    if (!on && wasEnabled) {
        keyboard.releaseAll();
        newSession();
    }
    wasEnabled = on;
    sessionTick();
    http.handleClient();
    delay(2);
}
