#include "../fpv/timer/MangoTelemetry/Frame.h"
#include <cassert>
#include <iostream>
#include <string>

int main() {
  Decoder decoder;
  Frame frame{};
  auto feed = [&](std::string line) {
    unsigned count = 0;
    for (char c : line) count += decoder.feed(c, frame);
    return count;
  };
  assert(feed("F1,1250,36,35,89,2,7\n") == 1);
  assert(frame.elapsedMs == 1250 && frame.kmh == 36 && frame.heightDm == 35);
  assert(frame.battery == 89 && frame.gates == 2 && frame.total == 7);
  for (const auto &invalid : {
    "F1,1,0,0,0,0,0,\n", "F1,0,0,0,100,1,0\n", "F2,0,0,0,0,0,0\n",
    "F1,0,0,0,101,1,4\n", "F1,0,-1,0,100,0,0\n", "F1,0,,0,100,0,0\n",
    "F1,0,0,0,0,0,0junk\n", "F1,4294967296,0,0,0,0,0\n", "GATE,2,7348\n"
  }) assert(!feed(invalid));
  assert(!feed(std::string(1000, 'f') + "F1,0,0,0,0,0,0\n"));
  assert(!feed(std::string(1, '\0') + "F1,0,0,0,0,0,0\n"));
  assert(frame.elapsedMs == 1250);
  assert(!feed("F1,0,0,"));
  assert(feed("0,0,0,0\nF1,5999999,999,9999,100,999,999\n") == 2);
  assert(frame.elapsedMs == 5999999 && frame.total == 999);
  std::cout << "ESP32 decoder, bounds, truncation, malformed input and recovery OK\n";
}
