import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import pilot

HERE = Path(__file__).resolve().parent
SAMPLE = HERE / "example.json"


class PilotTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(SAMPLE.read_text(encoding="utf-8"))
        for key in ("checks", "approvals"):
            self.data[key] = dict.fromkeys(self.data[key], True)

    def test_costs_and_differences(self):
        result = pilot.evaluate(self.data)
        self.assertEqual(result["status"], "review")
        self.assertEqual(result["delta"]["p95_ms"], 7)
        self.assertEqual(result["delta"]["cpu_pct"], 2)
        self.assertEqual(result["delta"]["support_min"], 10)
        self.assertEqual(result["seats"], 6)
        self.assertEqual(result["licenses_kop"], 900000)
        self.assertEqual(result["labor_kop"], 240000)
        self.assertEqual(result["pilot_kop"], 1140000)
        self.assertEqual(result["renewal_kop"], 1380000)
        self.assertEqual(pilot.rub(1140001), "11 400,01 ₽")

    def test_labor_half_kopeck_rounds_up(self):
        self.data["costs"].update(hourly_kop=1, setup_min=0)
        self.assertEqual(pilot.evaluate(self.data)["labor_kop"], 1)

    def test_no_approval_or_rollback_never_advances(self):
        for area in ("approvals", "checks"):
            for k in self.data[area]:
                with self.subTest(area=area, gate=k):
                    self.data[area][k] = False
                    r = pilot.evaluate(self.data)
                    self.assertEqual(r["status"], "hold")
                    self.assertEqual(len(r["reasons"]), 1)
                    self.data[area][k] = True

    def test_mismatches_and_duplicate_ids(self):
        for number in [4, 6]:
            self.data["candidate"]["files"][-1][0] = number
            with self.assertRaises(ValueError):
                pilot.evaluate(self.data)

    def test_multiple_thresholds_hold(self):
        self.data["limits"].update(min_files=6, max_pilot_kop=1139999, max_cpu_increase_pp=1,
                                   max_support_increase_min=9, max_p95_increase_ms=6)
        self.data["candidate"]["files"][0][2] = True
        self.data["candidate"]["controls_detected"] = 1
        self.assertEqual(len(pilot.evaluate(self.data)["reasons"]), 7)

    def test_sample_order_and_p95_boundary(self):
        rows = [[i, i * 10, False] for i in range(1, 21)]
        rows[-1][1] = 30000
        self.data["baseline"]["files"] = rows
        self.data["candidate"]["files"] = rows[::-1]
        self.data["candidate"]["files"][0][2] = True
        self.data["limits"]["max_false_per_10000"] = 500
        result = pilot.evaluate(self.data)
        self.assertEqual(result["candidate"]["p95_ms"], 190)
        self.assertEqual(result["status"], "review")
        self.data["limits"]["max_false_per_10000"] = 499
        self.assertEqual(pilot.evaluate(self.data)["status"], "hold")

    def test_schema_failures(self):
        for group, key, value in [
            ("costs", "spares", -1), ("approvals", "license", "true"),
            ("candidate", "cpu_pct", False), ("candidate", "files", []),
            ("candidate", "cpu_pct", 101), ("baseline", "unknown", 12),
            ("candidate", "controls_detected", 3), ("limits", "min_controls_detected", 0),
            ("baseline", "files", [["filename", 25, False]]),
        ]:
            with self.subTest(group=group, key=key):
                obj = {**self.data, group: {**self.data[group], key: value}}
                with self.assertRaises(ValueError):
                    pilot.evaluate(obj)

    def run_cli(self, path):
        return subprocess.run([sys.executable, "-B", str(HERE / "pilot.py"), str(path), "--json"],
                              capture_output=True, text=True, check=False)

    def test_offline_example_holds(self):
        proc = self.run_cli(SAMPLE)
        self.assertEqual(proc.returncode, 1)
        self.assertEqual(json.loads(proc.stdout)["status"], "hold")

    def test_safe_error_and_exit_codes(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "test.json"
            for raw in ['{"x":1, "x":"private"}', '{"private":false}', 'private']:
                path.write_text(raw, encoding="utf-8")
                proc = self.run_cli(path)
                self.assertEqual(proc.returncode, 2)
                self.assertNotIn("private", proc.stdout + proc.stderr)
            path.write_text(json.dumps(self.data), encoding="utf-8")
            self.assertEqual(self.run_cli(path).returncode, 0)


if __name__ == "__main__":
    unittest.main()
