#pragma once
#include <stdint.h>
#include <string.h>

// The broker assigns a fresh 24-hex-digit ID. Keep every live ID through reconnects.
struct LampCommands {
    struct Entry {
        char id[25], op[5];
        int64_t expiry;
    };
    Entry seen[32] = {};

    const char *receive(const uint8_t *data, size_t n, int64_t now, char id[25], bool &apply) {
        apply = false;
        if (n < 41 || n > 43 || memcmp(data, "v1 ", 3) || data[27] != ' ' || data[38] != ' ')
            return nullptr;
        for (int i = 3; i < 27; ++i) {
            if (!((data[i] >= 'a' && data[i] <= 'f') || (data[i] >= '0' && data[i] <= '9')))
                return nullptr;
        }
        memcpy(id, data + 3, 24);
        id[24] = 0;
        int64_t expiry = 0;
        for (int i = 28; i < 38; ++i) {
            if (data[i] < '0' || data[i] > '9')
                return nullptr;
            expiry = expiry * 10 + data[i] - '0';
        }
        const char *op = n == 41 && !memcmp(data + 39, "on", 2) ? "on" :
                         n == 42 && !memcmp(data + 39, "off", 3) ? "off" :
                         n == 43 && !memcmp(data + 39, "ping", 4) ? "ping" : nullptr;
        if (!op)
            return nullptr;
        if (now < 1704067200 || expiry > now + 30)
            return "clock";
        if (expiry <= now)
            return "expired";
        Entry *freeSlot = nullptr;
        for (auto &item : seen) {
            if (item.expiry <= now)
                freeSlot = &item;
            else if (!strcmp(id, item.id))
                return item.expiry == expiry && !strcmp(op, item.op) ? op : "conflict";
        }
        if (!freeSlot)
            return "busy";
        freeSlot->expiry = expiry;
        strcpy(freeSlot->op, op);
        strcpy(freeSlot->id, id);
        apply = true;
        return op;
    }
};
