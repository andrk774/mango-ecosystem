#pragma once

#include <stdint.h>

// A whole line must pass validation before it can replace the previous frame.
struct Frame {
  uint32_t elapsedMs, kmh, heightDm, battery, gates, total;
};

class Decoder {
 public:
  bool feed(char c, Frame &out) {
    if (c != '\n') {
      if (c < ' ' || c > '~' || size >= sizeof(line) - 1) {
        invalid = true;
      } else if (!invalid) {
        line[size++] = c;
      }
      return false;
    }
    line[size] = '\0';
    bool ok = !invalid && parse(out);
    size = 0;
    invalid = false;
    return ok;
  }

 private:
  char line[48];
  unsigned size = 0;
  bool invalid = false;

  bool parse(Frame &out) const {
    if (size < 14 || line[0] != 'F' || line[1] != '1' || line[2] != ',') return false;
    const char *p = line + 3;
    constexpr uint32_t limits[] = {5999999, 999, 9999, 100, 999, 999};
    uint32_t values[6] = {};
    for (unsigned i = 0; i < 6; i++) {
      if (*p < '0' || *p > '9') return false;
      while (*p >= '0' && *p <= '9') {
        values[i] = values[i] * 10 + (*p++ - '0');
        if (values[i] > limits[i]) return false;
      }
      if (*p++ != (i == 5 ? '\0' : ',')) return false;
    }
    if (values[4] > values[5]) return false;
    out = {values[0], values[1], values[2], values[3], values[4], values[5]};
    return true;
  }
};
