import io
import unittest
from datetime import date
import upload_checks as checks

DAY = date(2026, 1, 2)
TEST = "TestScanRoutesBeforePublishing"


def run_go(action="PASS", package=checks.SOCIAL, result="1.212s"):
    return io.StringIO(f"=== RUN   {TEST}\n--- {action}: {TEST} (0.01s)\nPASS\nok  {package}  {result}\n")


class UploadChecksTest(unittest.TestCase):
    def test_unique_inventory(self):
        rows = checks.report(set(), DAY)
        self.assertEqual(len(rows), 30)
        self.assertEqual(len({(r["app"], r["route"]) for r in rows}), 30)
        self.assertFalse(any(r["tested"] or r["scope"] for r in rows))

    def test_exact_package(self):
        results = checks.go_results(run_go())
        rows = [r for r in checks.report(results, DAY) if r["tested"]]
        self.assertEqual(len(rows), 8)
        self.assertTrue(all(r["app"] == "SocialNet" for r in rows))
        self.assertEqual([r["route"] for r in rows if "приём" in r["scope"]], ["documents"])
        other = checks.go_results(run_go(package="example/internal/httpapi"))
        self.assertFalse(any(r["tested"] for r in checks.report(other, DAY)))

    def test_ignore_skips_and_refuse_incomplete_go(self):
        self.assertFalse(checks.go_results(run_go(action="SKIP")))
        for data in (run_go(action="FAIL"), run_go(result="(cached)"),
                     io.StringIO(f"=== RUN   {TEST}\n"), io.StringIO("FAIL\ntest output\n")):
            with self.assertRaises(ValueError):
                checks.go_results(data)

    def test_mail_result_does_not_cover_webdav(self):
        results = {(checks.CLOUD+"mail", "TestSendScansAllAttachmentsBeforeSMTP")}
        rows = [r for r in checks.report(results, DAY) if r["tested"]]
        self.assertEqual([r["route"] for r in rows], ["Письмо с вложением"])
        self.assertEqual(rows[0]["tested"], "2026-01-02")

    def test_junit_and_sanitized_export(self):
        xml = ('<testsuite tests="1" failures="0" errors="0"><testcase classname="'
               + checks.STORAGE + '" name="harmlessControlMarkerNeverReplacesTheCleanObject()">'
               '</testcase><system-out>private-fixture</system-out></testsuite>')
        rows = checks.report(checks.junit_results(xml), DAY)
        self.assertEqual([r["route"] for r in rows if r["tested"]], ["attachments/{id}/content"])
        self.assertNotIn("private-fixture", checks.markdown(rows))
        self.assertFalse(checks.junit_results(xml.replace("</testcase>", "<skipped/></testcase>")))
        for raw in (xml.replace('tests="1"', 'tests="2"'), xml.replace("</testcase>", "<failure/></testcase>"),
                    "<!DOCTYPE testsuite>" + xml):
            with self.assertRaises(ValueError):
                checks.junit_results(raw)


if __name__ == "__main__":
    unittest.main()
