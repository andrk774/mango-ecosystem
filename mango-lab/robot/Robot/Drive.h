#pragma once
#include <Arduino.h>
// DRV8833. Never drive the two inputs of one winding at the same time.
class Drive {
    uint8_t pin[4], sleepPin;
    char last = 'S';
    int duty = 0;
    void motor(int n, int v) {
        ledcWrite(pin[n + 1], 0);
        ledcWrite(pin[n], 0);
        if (v)
            ledcWrite(pin[n + (v < 0)], abs(v));
    }

  public:
    Drive(int a, int b, int c, int d, int sleep)
        : pin{uint8_t(a), uint8_t(b), uint8_t(c), uint8_t(d)}, sleepPin(sleep) {}
    void begin() {
        pinMode(sleepPin, OUTPUT);
        digitalWrite(sleepPin, LOW);
        for (auto p : pin) {
            pinMode(p, OUTPUT);
            digitalWrite(p, LOW);
        }
        for (int i = 0; i < 4; i++)
            if (!ledcAttachChannel(pin[i], 18000, 8, 4 + i))
                while (true)
                    delay(100);
    }
    void apply(char m, bool ramp = false) {
        if (ramp && m != 'S' && last == m && duty < 112) {
            duty += 8;
            ledcWrite(pin[m == 'F' || m == 'R' ? 0 : 1], duty);
            ledcWrite(pin[m == 'F' || m == 'L' ? 2 : 3], duty);
            return;
        }
        if (last == m)
            return;
        digitalWrite(sleepPin, LOW);
        motor(0, 0);
        motor(2, 0);
        if (m != 'S') {
            delayMicroseconds(200);
            duty = ramp ? 40 : 112;
            motor(0, m == 'F' || m == 'R' ? duty : m == 'B' || m == 'L' ? -duty : 0);
            motor(2, m == 'F' || m == 'L' ? duty : m == 'B' || m == 'R' ? -duty : 0);
        }
        if (m == 'F' || m == 'L' || m == 'B' || m == 'R')
            digitalWrite(sleepPin, HIGH);
        last = m;
    }
};
