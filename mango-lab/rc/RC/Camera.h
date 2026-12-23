#pragma once
#include <stdint.h>

// Single-threaded WebServer dispatcher. An owner must transfer through STOP.
// Delivery of a video frame never renews the chosen permission period.
struct InputLease {
    int owner = -1;
    uint32_t since = 0, duration = 0, stopped = 0, serial = 0;
    bool neutralizing = false;
    bool active(uint32_t now) const { return owner >= 0 && now - since < duration; }
    void revoke(uint32_t now) {
        owner = -1;
        stopped = now;
        neutralizing = true;
    }
    bool available(uint32_t now) const {
        return owner < 0 && (!neutralizing || now - stopped >= 450);
    }
    bool claim(int id, uint32_t now, uint32_t seconds) {
        if (id < 0 || !available(now) || (seconds != 15 && seconds != 60 && seconds != 300))
            return false;
        owner = id;
        since = now;
        duration = seconds * 1000;
        serial = 0;
        return true;
    }
    bool accept(int id, uint32_t now, uint32_t seq) {
        if (!active(now) || id != owner || seq <= serial || seq > 999999999)
            return false;
        serial = seq;
        return true;
    }
};

#ifndef MANGO_LEASE_TEST
#include "Screen.h"
#include <WebServer.h>
#include <WiFi.h>
#include <esp_camera.h>

static WebServer http(80);
struct Viewer {
    String token;
    uint32_t lastFrame = 0;
    bool hasFrame = false;
};
static Viewer viewers[4];
static InputLease lease;
static String permission;
static void (*stopInput)();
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
static int viewer() {
    if (!hostOk() || (http.hasHeader("Origin") && http.header("Origin") != "http://192.168.4.1"))
        return -1;
    String key = http.header("X-Mango");
    if (key.length() != 24)
        return -1;
    for (int i = 0; i < 4; ++i)
        if (key == viewers[i].token && millis() - viewers[i].lastFrame < 300000UL)
            return i;
    return -1;
}
static void revokeInput() {
    stopInput();
    lease.revoke(millis());
    permission = "";
    Serial.println("Input disabled · STOP");
}
static void sessionTick() {
    const uint32_t now = millis();
    if (lease.owner >= 0 && (!lease.active(now) || now - viewers[lease.owner].lastFrame >= 950))
        revokeInput();
    static int previous = -1;
    int state = lease.owner >= 0 ? 2 : 0;
    for (auto &v : viewers) {
        if (now - v.lastFrame >= 300000UL)
            v.token = "";
        if (!state && v.hasFrame && now - v.lastFrame < 1500)
            state = 1;
    }
    if (previous != state) {
        Serial.println(state == 2 ? "INPUT" : state ? "VIEW" : "DISCONNECTED");
        previous = state;
    }
}
static void noCache() {
    http.sendHeader("Cache-Control", "no-store");
    http.sendHeader("X-Frame-Options", "DENY");
    http.sendHeader("X-Content-Type-Options", "nosniff");
    http.sendHeader("Cross-Origin-Resource-Policy", "same-origin");
}
static void newSession() {
    if (stopInput)
        revokeInput();
    for (auto &v : viewers)
        v = Viewer{};
}
static void serve(const char *name, bool (*enabled)(), void (*reset)(), bool (*act)(String)) {
    stopInput = reset;
    WiFi.mode(WIFI_AP);
    String pw = randomWord().substring(0, 16);
    if (!WiFi.softAP(name, pw.c_str(), 6, false, 1)) {
        Serial.println("AP error");
        return;
    }
    Serial.printf("\nWi-Fi: %s\nWPA2: %s\nhttp://192.168.4.1/\n", name, pw.c_str());
    static const char *headers[] = {"X-Mango", "Origin", "X-Mango-Input"};
    http.collectHeaders(headers, 3);
    newSession();
    http.on("/", HTTP_GET, []() {
        if (!hostOk())
            return http.send(403);
        sessionTick();
        for (int i = 0; i < 4; ++i) {
            Viewer &v = viewers[i];
            // Opening a second page must never interrupt the current operator.
            if (i == lease.owner || (v.token.length() && millis() - v.lastFrame < 5000))
                continue;
            v.token = randomWord();
            v.lastFrame = millis();
            v.hasFrame = false;
            String html = SCREEN;
            html.replace("__SESSION__", v.token);
            noCache();
            return http.send(200, "text/html; charset=utf-8", html);
        }
        http.send(429, "text/plain", "Four views active. Close one and retry after 5 seconds.");
    });
    http.on("/claim", HTTP_POST, [enabled]() {
        sessionTick();
        int id = viewer();
        if (id < 0 || !enabled() || !viewers[id].hasFrame ||
            millis() - viewers[id].lastFrame >= 950)
            return http.send(403);
        String raw = http.arg("plain");
        if (raw != "15" && raw != "60" && raw != "300")
            return http.send(400);
        if (!lease.claim(id, millis(), raw.toInt()))
            return http.send(409);
        stopInput();
        permission = randomWord();
        noCache();
        http.send(200, "text/plain", permission);
    });
    http.on("/release", HTTP_POST, []() {
        if (lease.owner < 0 || viewer() != lease.owner || permission != http.header("X-Mango-Input"))
            return http.send(403);
        revokeInput();
        http.send(204);
    });
    http.on("/frame", HTTP_GET, [enabled]() {
        sessionTick();
        int id = viewer();
        if (id < 0)
            return http.send(403);
        if (!enabled())
            return http.send(423);
        camera_fb_t *frame = esp_camera_fb_get();
        if (!frame)
            return http.send(503);
        if (enabled()) {
            sessionTick();
            viewers[id].hasFrame = true;
            viewers[id].lastFrame = millis();
            noCache();
            http.sendHeader("X-Mango-Role", lease.owner == id ? "owner" :
                            lease.available(millis()) ? "ready" : "observer");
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
        sessionTick();
        int id = viewer();
        if (id < 0 || lease.owner != id || permission != http.header("X-Mango-Input"))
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
        if (String(seq) != number || !lease.accept(id, millis(), seq))
            return http.send(409);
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
        // No keystrokes or pointer coordinates in the log.
        Serial.printf("Input accepted #%lu at %lu ms\n", (unsigned long)seq,
                      (unsigned long)millis());
        http.send(200, "text/plain", "ok");
    });
    http.begin();
}
#endif
