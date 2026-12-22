// ESP32 DevKit WROOM, SSD1306 128 x 64. Display of simulator data only.
#include <Arduino.h>
#include <Wire.h>
#include <Adafruit_SSD1306.h>
#include "Frame.h"

constexpr uint8_t OLED = 0x3c;
Adafruit_SSD1306 screen(128, 64, &Wire, -1);
Decoder decoder;
Frame frame;
uint32_t lastFrame, lastHello;
bool active = false;

void idle() {
  screen.clearDisplay();
  screen.setTextSize(2);
  screen.setCursor(10, 9);
  screen.print("MANGO FPV");
  screen.setTextSize(1);
  screen.setCursor(7, 37);
  screen.print("SIM / WAITING FOR");
  screen.setCursor(7, 49);
  screen.print("FLIGHT DATA  USB");
  screen.display();
}

void drawFrame() {
  screen.clearDisplay();
  screen.setCursor(0, 0);
  screen.setTextSize(1);
  uint32_t ms = frame.elapsedMs;
  screen.printf("SIM %02u:%02u.%02u  %3u%%", ms / 60000, ms / 1000 % 60,
                ms / 10 % 100, frame.battery);
  screen.drawRect(0, 10, 128, 4, SSD1306_WHITE);
  screen.fillRect(1, 11, 126 * frame.battery / 100, 2, SSD1306_WHITE);
  screen.setTextSize(2);
  screen.setCursor(0, 17);
  screen.printf("%3u km/h", frame.kmh);
  screen.setCursor(0, 35);
  screen.printf("%3u.%u m", frame.heightDm / 10, frame.heightDm % 10);
  screen.setCursor(0, 56);
  screen.setTextSize(1);
  screen.printf("GATES %u / %u", frame.gates, frame.total);
  screen.display();
}

void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);
  Wire.beginTransmission(OLED);
  if (Wire.endTransmission() != 0 ||
      !screen.begin(SSD1306_SWITCHCAPVCC, OLED, false, false)) {
    // Never announce a missing display as ready.
    while (true) {
      Serial.println("OLED ERROR");
      delay(1000);
    }
  }
  screen.setTextColor(SSD1306_WHITE);
  screen.setTextWrap(false);
  idle();
}

void loop() {
  bool changed = false;
  while (Serial.available()) {
    if (decoder.feed(Serial.read(), frame)) changed = true;
  }
  uint32_t now = millis();
  if (changed) {
    lastFrame = now;
    active = true;
    drawFrame();
  } else if (active && now - lastFrame >= 2000) {
    active = false;
    idle();
  }
  if (!active && now - lastHello >= 1000) {
    lastHello = now;
    Serial.println("MANGO-OLED 1");
  }
  delay(2);
}
