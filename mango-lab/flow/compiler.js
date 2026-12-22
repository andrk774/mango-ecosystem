// Pure functions shared by the browser, the example builder and the tests.
const Flow = (() => {
  const boards = {
    dev: {
      label: "ESP32 DevKit · WROOM",
      pins: [25, 26, 27, 32, 33, 18, 19, 21, 22, 23],
      adc: [32, 33],
    },
    s3: {
      label: "Waveshare ESP32-S3-ETH",
      pins: [16, 17, 18, 15, 38, 39, 40, 41],
      adc: [16, 17, 18, 15],
    },
  };
  function make(board = "dev") {
    return {
      version: 1,
      board,
      rules: [
        {
          source: "button",
          input: boards[board].pins[0],
          op: "follow",
          output: boards[board].pins[1],
          value: 1000,
        },
      ],
    };
  }
  function check(p) {
    if (
      !p ||
      p.version !== 1 ||
      typeof p.board !== "string" ||
      !Object.hasOwn(boards, p.board) ||
      !Array.isArray(p.rules) ||
      !p.rules.length ||
      p.rules.length > 4
    )
      throw Error("Проверьте версию, плату и число цепочек (1–4).");
    const b = boards[p.board],
      used = new Set();
    for (const r of p.rules) {
      if (
        !r ||
        !["button", "analog", "timer"].includes(r.source) ||
        !["follow", "not", "toggle"].includes(r.op)
      )
        throw Error("Неизвестный блок");
      if (
        !Number.isInteger(r.value) ||
        r.value < (r.source === "timer" ? 100 : 0) ||
        r.value > (r.source === "timer" ? 30000 : 4095)
      )
        throw Error("Порог 0–4095, интервал 100–30000 мс.");
      if (
        !b.pins.includes(r.input) ||
        !b.pins.includes(r.output) ||
        (r.source === "analog" && !b.adc.includes(r.input))
      )
        throw Error("Выберите доступный GPIO.");
      for (const pin of r.source === "timer" ? [r.output] : [r.input, r.output]) {
        if (used.has(pin)) throw Error("GPIO " + pin + " уже занят. Выберите другой контакт.");
        used.add(pin);
      }
    }
    return true;
  }
  function update(r, m, now) {
    const raw =
      r.source === "timer"
        ? Math.floor(now / r.value) % 2 === 1
        : r.source === "button"
          ? !!m.pressed
          : m.level >= r.value;
    if (raw && !m.was) m.latch = !m.latch;
    m.was = raw;
    return r.op === "toggle" ? !!m.latch : r.op === "not" ? !raw : raw;
  }
  function compile(p) {
    check(p);
    const setup = [],
      loop = [];
    p.rules.forEach((r, i) => {
      setup.push("  pinMode(" + r.output + ", OUTPUT);", "  digitalWrite(" + r.output + ", LOW);");
      if (r.source !== "timer")
        setup.push(
          "  pinMode(" + r.input + ", " + (r.source === "button" ? "INPUT_PULLUP" : "INPUT") + ");",
        );
      const lines = ["  { // Branch " + (i + 1)];
      if (r.source === "button") {
        lines.push(
          "    static bool raw = false, input = false;",
          "    static uint32_t changed = 0;",
          "    bool sample = digitalRead(" + r.input + ") == LOW;",
          "    if (sample != raw) { raw = sample; changed = now; }",
          "    if (now - changed >= 30) input = raw;",
        );
      } else if (r.source === "analog")
        lines.push("    bool input = analogRead(" + r.input + ") >= " + r.value + ";");
      else lines.push("    bool input = (now / " + r.value + "UL) % 2;");
      if (r.op === "toggle")
        lines.push(
          "    static bool prev = false, latch = false;",
          "    if (input && !prev) latch = !latch;",
          "    prev = input;",
        );
      lines.push(
        "    digitalWrite(" +
          r.output +
          ", " +
          { follow: "input", not: "!input", toggle: "latch" }[r.op] +
          " ? HIGH : LOW);",
        "  }",
      );
      loop.push(...lines);
    });
    return [
      "// Mango Flow 0.1 | " + boards[p.board].label,
      "#include <Arduino.h>",
      "",
      "void setup() {",
      ...setup,
      "}",
      "",
      "void loop() {",
      "  const uint32_t now = millis();",
      ...loop,
      "  delay(5);",
      "}",
      "",
    ].join("\n");
  }
  return { make, boards, check, update, compile };
})();
if (typeof module !== "undefined") module.exports = Flow;
