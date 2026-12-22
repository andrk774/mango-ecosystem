// Mango Flow 0.1 | Waveshare ESP32-S3-ETH
#include <Arduino.h>

void setup() {
  pinMode(17, OUTPUT);
  digitalWrite(17, LOW);
  pinMode(16, INPUT_PULLUP);
}

void loop() {
  const uint32_t now = millis();
  { // Branch 1
    static bool raw = false, input = false;
    static uint32_t changed = 0;
    bool sample = digitalRead(16) == LOW;
    if (sample != raw) { raw = sample; changed = now; }
    if (now - changed >= 30) input = raw;
    digitalWrite(17, input ? HIGH : LOW);
  }
  delay(5);
}
