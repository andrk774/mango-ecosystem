#pragma once
#include <stdint.h>
#include <string.h>
// One action = a 400 ms pulse followed by a 200 ms coast period.
struct Lesson {
    char program[17] = "FFRFF";
    uint32_t start = 0;
    bool running = false, ready = false;
    bool load(const char *s) {
        size_t n = strlen(s);
        if (running || !n || n > 16 || strspn(s, "FBLRW") != n)
            return false;
        strcpy(program, s);
        ready = false;
        return true;
    }
    char step(uint32_t now, bool button, bool clear, bool cancel) {
        if (!clear || cancel) {
            running = ready = false;
            return 'S';
        }
        if (!button) {
            running = false;
            ready = true;
            return 'S';
        }
        if (ready) {
            start = now;
            running = true;
            ready = false;
        }
        if (!running)
            return 'S';
        uint32_t dt = now - start;
        if (dt / 600 >= strlen(program)) {
            running = false;
            return 'S';
        }
        char op = program[dt / 600];
        return dt % 600 < 400 && op != 'W' ? op : 'S';
    }
};
