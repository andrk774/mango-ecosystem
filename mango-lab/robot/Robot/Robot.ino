#include "Drive.h"
#include "Lesson.h"
Drive drive(25, 26, 18, 19, 33);
Lesson lesson;
constexpr int BUTTON = 32, CLEAR = 27;
void setup() {
    drive.begin();
    pinMode(BUTTON, INPUT_PULLUP);
    pinMode(CLEAR, INPUT_PULLUP);
    Serial.begin(115200);
    Serial.println("MANGO ROBOT 1");
}
void loop() {
    static char cmd[19];
    static unsigned n;
    static bool invalid;
    static uint32_t lastRelease;
    bool cancel = false;
    bool pressed = digitalRead(BUTTON) == LOW;
    if (!pressed)
        lastRelease = millis();
    for (int i = 0; i < 24 && Serial.available(); i++) {
        char c = Serial.read();
        cancel = true;
        if (c == '\r')
            continue;
        if (c == '\n') {
            cmd[n] = 0;
            if (n == 1 && cmd[0] == '!')
                Serial.println("STOP");
            else if (!invalid && !pressed && lesson.load(cmd))
                Serial.println("OK");
            else
                Serial.println("REJECT");
            n = 0;
            invalid = false;
        } else if (n >= sizeof(cmd) - 1 || !c)
            invalid = true;
        else
            cmd[n++] = c;
    }
    bool clear = digitalRead(CLEAR) == LOW;
    bool stable = pressed && millis() - lastRelease >= 40;
    // Pressing during an obstruction cannot start the lesson after it clears.
    if (pressed && !stable) {
        if (!clear || cancel)
            lesson.step(millis(), true, clear, true);
        drive.apply('S');
    } else
        drive.apply(lesson.step(millis(), pressed, clear, cancel));
    delay(4);
}
