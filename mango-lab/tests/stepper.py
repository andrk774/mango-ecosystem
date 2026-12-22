"""Run an actual generated Arduino loop against a deterministic microsecond clock."""

import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sketch = subprocess.check_output(
    [
        "node",
        "-e",
        """
    const graph = require("./flow/graph");
    const p = graph.make("dev", ["value","motor"]);
    p.nodes[0].value=4095;
    p.nodes[1].value=200;
    process.stdout.write(graph.compile(p));
    """,
    ],
    cwd=root,
    text=True,
)
with tempfile.TemporaryDirectory() as directory:
    path = Path(directory)
    (path / "Arduino.h").write_text(
        """
#include <stdint.h>
#include <stdio.h>
constexpr int OUTPUT=1, LOW=0, HIGH=1;
struct { void begin(int) {} } Serial;
uint64_t clockUs = UINT32_MAX - 500000;
int pulses = 0;
void pinMode(int, int) {}
void digitalWrite(int, int value) { pulses += value == HIGH; }
uint32_t millis() { return clockUs / 1000; }
uint32_t micros() { return clockUs; }
void delayMicroseconds(int t) { clockUs += t; }
void delay(int t) { clockUs += t * 1000; }
"""
    )
    for hz in (200, 180, 67, 1):
        source = sketch.replace("K2 = 200;", f"K2 = {hz};")
        (path / "test.cpp").write_text(
            source
            + """
int main() {
  setup();
  const auto start = clockUs;
  while (clockUs < start + 10000000) loop();
  printf("%d", pulses);
}
"""
        )
        exe = path / "test"
        subprocess.run(
            ["g++", "-std=c++17", "-I", path, path / "test.cpp", "-o", exe], check=True
        )
        count = int(subprocess.check_output([exe]))
        print(f"{hz} steps/s -> {count} pulses in 10 seconds")
        assert abs(count - hz * 10) <= 1
