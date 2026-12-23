#include "Camera.h"
#include "Drive.h"
#include "Safety.h"
#include "Screen.h"
Drive drive(13, 14, 2, 15, 12);
portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;
Safety safety;
static bool command(String body) {
    portENTER_CRITICAL(&lock);
    bool ok = body.length() == 1 && safety.command(body[0], millis());
    portEXIT_CRITICAL(&lock);
    return ok;
}
static void stopDrive() { command("S"); }
static void monitor(void *) {
    while (true) {
        bool paired = WiFi.softAPgetStationNum() == 1;
        portENTER_CRITICAL(&lock);
        char movement = safety.check(millis(), paired);
        portEXIT_CRITICAL(&lock);
        drive.apply(movement, true);
        vTaskDelay(pdMS_TO_TICKS(10));
    }
}
void setup() {
    Serial.begin(115200);
    drive.begin();
    if (!initCamera()) {
        Serial.println("No camera / PSRAM");
        return;
    }
    if (xTaskCreate(monitor, "motor-limit", 4096, nullptr, 4, nullptr) != pdPASS)
        return;
    serve("Mango-RC", []() { return true; }, stopDrive, command);
}
void loop() {
    sessionTick();
    http.handleClient();
    delay(1);
}
