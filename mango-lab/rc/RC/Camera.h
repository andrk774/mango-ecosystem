#pragma once
#include "Screen.h"
#include <WebServer.h>
#include <WiFi.h>
#include <esp_camera.h>

static WebServer http(80);
static String token;
static uint32_t serialNumber, lastInput;
static bool initCamera() {
    camera_config_t c = {};
    c.ledc_channel = LEDC_CHANNEL_0;
    c.ledc_timer = LEDC_TIMER_0;
#ifdef MANGO_KVM
    c.pin_pwdn = -1;
    c.pin_xclk = 10;
    c.pin_sccb_sda = 40;
    c.pin_sccb_scl = 39;
    c.pin_d0 = 15;
    c.pin_d1 = 17;
    c.pin_d2 = 18;
    c.pin_d3 = 16;
    c.pin_d4 = 14;
    c.pin_d5 = 12;
    c.pin_d6 = 11;
    c.pin_d7 = 48;
    c.pin_vsync = 38;
    c.pin_href = 47;
    c.pin_pclk = 13;
    c.frame_size = FRAMESIZE_SVGA;
#else
    c.pin_pwdn = 32;
    c.pin_xclk = 0;
    c.pin_sccb_sda = 26;
    c.pin_sccb_scl = 27;
    c.pin_d0 = 5;
    c.pin_d1 = 18;
    c.pin_d2 = 19;
    c.pin_d3 = 21;
    c.pin_d4 = 36;
    c.pin_d5 = 39;
    c.pin_d6 = 34;
    c.pin_d7 = 35;
    c.pin_vsync = 25;
    c.pin_href = 23;
    c.pin_pclk = 22;
    c.frame_size = FRAMESIZE_QVGA;
#endif
    c.pin_reset = -1;
    c.xclk_freq_hz = 20000000;
    c.pixel_format = PIXFORMAT_JPEG;
    c.jpeg_quality = 12;
    c.fb_count = 2;
    c.fb_location = CAMERA_FB_IN_PSRAM;
    c.grab_mode = CAMERA_GRAB_LATEST;
    return psramFound() && esp_camera_init(&c) == ESP_OK;
}
static String randomWord() {
    char buf[25];
    snprintf(buf, sizeof buf, "%08lx%08lx%08lx", (unsigned long)esp_random(),
             (unsigned long)esp_random(), (unsigned long)esp_random());
    return String(buf);
}
static bool hostOk() { return http.hostHeader() == "192.168.4.1"; }
static bool allowed() {
    return millis() - lastInput < 300000UL && hostOk() && http.header("X-Mango") == token &&
           (!http.hasHeader("Origin") || http.header("Origin") == "http://192.168.4.1");
}
static void noCache() {
    http.sendHeader("Cache-Control", "no-store");
    http.sendHeader("X-Frame-Options", "DENY");
    http.sendHeader("X-Content-Type-Options", "nosniff");
    http.sendHeader("Cross-Origin-Resource-Policy", "same-origin");
}
static void newSession() {
    token = randomWord();
    serialNumber = 0;
    lastInput = millis();
    Serial.println("Session changed");
}
static void serve(const char *name, bool (*enabled)(), void (*reset)(), bool (*act)(String)) {
    WiFi.mode(WIFI_AP);
    String pw = randomWord().substring(0, 16);
    if (!WiFi.softAP(name, pw.c_str(), 6, false, 1)) {
        Serial.println("AP error");
        return;
    }
    Serial.printf("\nWi-Fi: %s\nWPA2: %s\nhttp://192.168.4.1/\n", name, pw.c_str());
    static const char *headers[] = {"X-Mango", "Origin"};
    http.collectHeaders(headers, 2);
    newSession();
    http.on("/", HTTP_GET, [reset]() {
        if (!hostOk())
            return http.send(403);
        reset();
        newSession();
        String html = SCREEN;
        html.replace("__SESSION__", token);
        noCache();
        http.send(200, "text/html; charset=utf-8", html);
    });
    http.on("/frame", HTTP_GET, [enabled]() {
        if (!allowed())
            return http.send(403);
        if (!enabled())
            return http.send(423);
        camera_fb_t *frame = esp_camera_fb_get();
        if (!frame)
            return http.send(503);
        if (enabled()) {
            noCache();
            http.sendHeader("X-Mango-Frame", String((unsigned long)frame->timestamp.tv_sec) + "." +
                                              String((unsigned long)frame->timestamp.tv_usec));
            http.setContentLength(frame->len);
            http.send(200, "image/jpeg", "");
            http.client().write(frame->buf, frame->len);
        } else
            http.send(403);
        esp_camera_fb_return(frame);
    });
    http.on("/input", HTTP_POST, [enabled, act, reset]() {
        if (!allowed())
            return http.send(403);
        if (!enabled()) {
            reset();
            return http.send(423);
        }
        String body = http.arg("plain");
        int colon = body.indexOf(':');
        if (body.length() > 36 || colon < 1 || colon > 9)
            return http.send(400);
        String number = body.substring(0, colon);
        uint32_t seq = number.toInt();
        if (!seq || seq > 999999999 || String(seq) != number || seq <= serialNumber)
            return http.send(409);
        serialNumber = seq;
        String op = body.substring(colon + 1);
        bool ok;
        if (op == "quality1" || op == "quality2" || op == "quality3") {
            sensor_t *sensor = esp_camera_sensor_get();
            ok = sensor && sensor->set_quality(sensor, op == "quality1"   ? 22
                                                       : op == "quality2" ? 12
                                                                          : 8) == 0;
        } else
            ok = act(op);
        if (!ok) {
            reset();
            return http.send(422);
        }
        lastInput = millis();
        // No keystrokes or pointer coordinates in the log.
        Serial.printf("Input accepted #%lu at %lu ms\n", (unsigned long)seq,
                      (unsigned long)lastInput);
        http.send(200, "text/plain", "ok");
    });
    http.begin();
}
