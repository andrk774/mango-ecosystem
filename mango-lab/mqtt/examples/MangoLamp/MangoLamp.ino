// Example for a dedicated ESP32 DevKit. Keep real Wi-Fi and MQTT credentials local.
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <time.h>
#include "Local.h"
#include "Commands.h"
LampCommands commands;
#ifdef MANGO_LAMP_OTA
#include "LampOTA.h"
#endif

WiFiClientSecure network;
PubSubClient client(network);
constexpr int LED_PIN = 26;
bool lit = false;

void report() { client.publish("mango/lamp/state", lit ? "on" : "off", true); }

void receive(char *topic, byte *data, unsigned int n) {
    if (strcmp(topic, "mango/lamp/command"))
        return;
    if (n == 4 && !memcmp(data, "ping", 4)) {
        client.publish("mango/lamp/telemetry", "{\"reply\":\"pong\"}");
        return;
    }
    char id[25];
    bool apply;
    const char *result = commands.receive(data, n, time(nullptr), id, apply);
    if (!result) {
        Serial.println("Invalid or unversioned command");
        return;
    }
    if (apply) {
        if (!strcmp(result, "ping"))
            client.publish("mango/lamp/telemetry", "{\"reply\":\"pong\"}");
        else {
            lit = !strcmp(result, "on");
            digitalWrite(LED_PIN, lit ? HIGH : LOW);
            report();
        }
    }
    char ack[40];
    snprintf(ack, sizeof ack, "%s %s", id, result);
    Serial.println(ack);
    client.publish("mango/lamp/ack", ack);
}

void setup() {
    pinMode(LED_PIN, OUTPUT);
    digitalWrite(LED_PIN, LOW);
    Serial.begin(115200);
    if (!strlen(WIFI_NAME) || strlen(DEVICE_PASSWORD) < 16 ||
        !strstr(ROOT_CA, "BEGIN CERTIFICATE")) {
        Serial.println("Configure Local.h first");
        return;
    }
    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
    configTime(0, 0, "pool.ntp.org", "time.google.com");
    network.setCACert(ROOT_CA);
    client.setServer(BROKER_DNS, 8883);
    client.setCallback(receive);
}

void loop() {
    static uint32_t last = 0;
#ifdef MANGO_LAMP_OTA
    testLamp(client.connected() && WiFi.status()==WL_CONNECTED);
    if (Serial.available() && client.connected() && Serial.readStringUntil('\n')=="UPDATE") {
        client.disconnect();
        network.stop();
        digitalWrite(LED_PIN, LOW);
        lit=false;
        if(lampUpdate()) ESP.restart();
        Serial.println("OTA rejected or unavailable");
    }
#endif
    if (WiFi.status() != WL_CONNECTED || time(nullptr) < 1704067200) {
        delay(100);
        return;
    }
    if (!client.connected()) {
        if (millis() - last < 5000) {
            delay(50);
            return;
        }
        last = millis();
        if (client.connect("lamp", "lamp", DEVICE_PASSWORD, "mango/lamp/state", 1, true,
                           "offline")) {
            if (client.subscribe("mango/lamp/command", 1))
                report();
            else
                client.disconnect();
        }
    }
    client.loop();
    delay(10);
}
