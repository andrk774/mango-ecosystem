#pragma once
#include <stdint.h>
struct Safety {
    uint32_t last = 0, began = 0;
    bool active = false;
    char requested = 'S';
    char check(uint32_t now, bool connected) {
        if (!connected || now - last >= 400 || now - began >= 8000)
            disarm();
        return active ? requested : 'S';
    }
    void disarm() {
        requested = 'S';
        active = false;
    }
    bool command(char op, uint32_t now) {
        if (op == 'S') {
            disarm();
            return true;
        }
        if (op == 'A') {
            active = true;
            began = last = now;
            requested = 'S';
            return true;
        }
        check(now, true);
        if (!active || (op != 'F' && op != 'B' && op != 'L' && op != 'R')) {
            disarm();
            return false;
        }
        last = now;
        requested = op;
        return true;
    }
};
