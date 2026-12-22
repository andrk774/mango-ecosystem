// Mango Flow 0.1 | ESP32 DevKit · WROOM
#include <Arduino.h>

void setup() {
  pinMode(26, OUTPUT);
  digitalWrite(26, LOW);
  pinMode(25, INPUT_PULLUP);
}

void loop() {
  const uint32_t now = millis();
  { // Branch 1
    static bool raw = false, input = false;
    static uint32_t changed = 0;
    bool sample = digitalRead(25) == LOW;
    if (sample != raw) { raw = sample; changed = now; }
    if (now - changed >= 30) input = raw;
    digitalWrite(26, input ? HIGH : LOW);
  }
  delay(5);
}
