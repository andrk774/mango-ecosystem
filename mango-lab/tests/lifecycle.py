"""Profile isolation and late asynchronous results on the unified Studio page."""

import os
import shutil
import unittest
from playwright.sync_api import sync_playwright, expect

url = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790") + "/"


class Studio(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(
            executable_path=shutil.which("chromium"),
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        p = self.browser.new_page(viewport={"width": 1366, "height": 900})
        p.set_default_timeout(5000)
        self.errors = []
        p.on("pageerror", lambda e: self.errors.append(str(e)))
        self.page = p
        self.click = p.click
        self.js = p.evaluate
        p.goto(url)

    def tearDown(self):
        self.page.close()
        self.assertFalse(self.errors)

    def switch(self):
        self.click("#profile")
        self.page.fill("#newname", "Beta")
        self.click("#create")

    def test_retro_checkpoint_before_profile_switch(self):
        self.click("#tabRetro")
        self.click("#play")
        self.switch()
        self.assertIsNone(
            self.js("get('flight',null)"), "Another profile inherited a game"
        )
        self.assertTrue(self.js("localStorage.getItem('ml2.space/Studio/flight')"))

    def test_robot_script_is_a_project(self):
        self.click("#tabRobot")
        self.click("#clear")
        self.click("[data-action=L]")
        self.switch()
        expect(self.page.locator("#route button")).to_have_count(5)
        self.click("#profile")
        self.click('[data-profile="0"]')
        self.page.reload()
        expect(self.page.locator("#route button")).to_have_count(1)
        self.js("restoreWorkspace(JSON.stringify(backupData()))")
        self.page.wait_for_selector("#studioHome")
        self.click("#tabRobot")
        expect(self.page.locator("#route button")).to_have_count(1)
        self.assertIn("↶", self.page.inner_text("#route"))

    def test_quick_delayed_file_cannot_replace_another_profile(self):
        self.click("#tabQuick")
        self.js(
            """() => {
            File.prototype.text = () => new Promise(ok=>window.finishRead=()=>ok(JSON.stringify(Flow.make('s3'))))
        }"""
        )
        with self.page.expect_file_chooser() as pending:
            self.click("#open")
        pending.value.set_files(
            dict(name="q.json", mimeType="application/json", buffer=b"{}")
        )
        self.page.wait_for_function("!!window.finishRead")
        self.switch()
        self.js("finishRead()")
        self.assertEqual(self.js("readQuick().board"), "dev")
        self.assertEqual(self.page.input_value(".tools select"), "dev")

    def test_empty_maze_roundtrip(self):
        self.click("#tabRetro")
        self.js("save('walls',[])")
        self.click("#gridGame")
        for i in [1, 2, 3, 4, 5, 6, 13, 20, 27, 34, 41, 48]:
            self.click(f'#maze [aria-label="{i}"]')
        self.click("#modal form button")
        self.assertEqual(self.js("get('maze-',null)"), 12)
        self.js("restoreWorkspace(JSON.stringify(backupData()))")
        self.page.wait_for_selector("#studioHome")
        self.assertEqual(self.js("get('maze-',null)"), 12)

    def test_invalid_profile_fields_rejected_atomically(self):
        for area, key, invalid in [
            ("lab", "program", "LX"),
            ("lab", "walls", [48]),
            ("lab", "blocks", [-1]),
            ("lab", "flight", "123x"),
            ("fpv", "selected", {}),
            ("fpv", "stage", -1),
            ("fpv", "coach", "on"),
            ("fpv", "laps", [-1]),
            ("fpv", "school", {"0": -3}),
        ]:
            with self.subTest(key=key):
                result = self.js(
                    """([area,key,v])=>{
                    const obj=JSON.parse(JSON.stringify(backupData()))
                    obj[area][key]=v
                    try {validBackup(obj);return false} catch {return true}
                }""",
                    [area, key, invalid],
                )
                self.assertTrue(result, key + " was accepted")
        self.assertEqual(self.js("listProfiles()"), ["Studio"])

    def fake_robot(self):
        self.click("#tabRobot")
        self.js(
            """()=>{
            const x=window.robotTest={writes:[],opens:0,closes:0,requests:0}
            const port={
                open:async()=>{x.opens++}, close:async()=>{x.closes++},
                readable:new ReadableStream({start(c){x.feed=t=>{try{c.enqueue(new TextEncoder().encode(t))}catch{}}}}),
                writable:new WritableStream({write(bytes){x.writes.push(new TextDecoder().decode(bytes));x.feed("OK\\r\\n")}})
            }
            Object.defineProperty(navigator,"serial",{configurable:true,value:{
              requestPort:()=>{x.requests++;return new Promise(ok=>x.grant=()=>ok(port))}
            }})
        }"""
        )
        self.click("#serial")

    def test_robot_abort_pending_port(self):
        self.fake_robot()
        self.click("#tabLibrary")
        self.page.wait_for_selector("#keepDrone")
        self.js("robotTest.grant()")
        self.js("robotTest.feed('MANGO ROBOT 1\\r\\n')")
        self.assertEqual(self.js("robotTest.opens"), 0)
        self.assertEqual(self.js("robotTest.writes"), [])

    def test_robot_cancel_if_route_changed(self):
        self.fake_robot()
        self.js("robotTest.grant()")
        self.click("#clear")
        self.js("robotTest.feed('MANGO ROBOT 1\\n')")
        self.page.wait_for_function("robotTest.closes===1")
        self.assertEqual(self.js("robotTest.writes"), [])

    def test_robot_serial_checks_complete_line(self):
        self.fake_robot()
        self.js("robotTest.grant()")
        self.js("robotTest.feed('MANGO ROBOT 10\\r\\n')")
        self.assertEqual(self.js("robotTest.writes"), [])
        self.js("robotTest.feed('MANGO RO')")
        self.js("robotTest.feed('BOT 1\\r\\n')")
        self.page.wait_for_function("robotTest.closes===1")
        self.assertEqual(self.js("robotTest.writes"), ["FFRFF\n"])
        self.assertIn("приняла", self.page.inner_text("#toast"))

    def test_assistant_fractional_seconds(self):
        self.click("#tabAssistant")
        self.click("#askFlow")
        self.page.fill("#task", "Мигать каждые 0,5 секунды")
        self.click("#suggest")
        self.click("#useProposal")
        self.page.wait_for_selector("#projectName")
        self.assertEqual(self.js("get('draft').p.nodes[0].value"), 500)

    def flight(self, action):
        self.js("a=>location.hash='FPV/'+a", action)
        f = self.page.frame_locator("#flightFrame")
        expect(f.locator("#fly")).to_be_enabled(timeout=30000)
        return f

    def test_new_track_keeps_selection_until_saved(self):
        self.js(
            """()=>{
            fpvSet("custom",[{name:"ABC",map:0,points:[[0,4,20]]}])
            fpvSet("selected",LabKit.courses.length)
        }"""
        )
        f = self.flight("new")
        f.locator("#dismiss").click()
        self.assertEqual(f.locator("#name").inner_text(), "ABC")
        self.assertEqual(
            self.js("fpvGet('selected')"), self.js("LabKit.courses.length")
        )
        self.click("#leaveFlight")
        self.page.wait_for_selector("#studioHome")
        f = self.flight("new")
        f.locator("#trackName").fill("Next")
        f.locator("#random").click()
        f.locator("#save").click()
        expect(f.locator("#name")).to_have_text("Next")
        self.assertEqual(self.js("fpvGet('custom').map(t=>t.name)"), ["ABC", "Next"])

    def test_hangar_keeps_unsaved_build_after_storage_failure(self):
        f = self.flight("hangar")
        f.locator('[data-model="7"]').click()
        self.js(
            """()=>{
            const orig=Storage.prototype.setItem;
            Storage.prototype.setItem=function(k,v){
                if (k==="fpv1.model") throw new DOMException("full","QuotaExceededError")
                orig.call(this,k,v)
            }
            window.undoQuota=()=>{Storage.prototype.setItem=orig}
        }"""
        )
        f.locator("#apply").click()
        self.assertTrue(
            f.locator("#apply").is_visible(), "Editor closed without saving"
        )
        self.assertIsNone(self.js("fpvGet('model',null)"))
        self.js("undoQuota()")
        f.locator("#apply").click()
        expect(f.locator("#machine")).to_contain_text("Octa")
        self.assertIn("Octa", self.js("fpvGet('model').name"))

    def test_retro_latest_checkpoint_is_available_without_leaving(self):
        self.click("#tabRetro")
        self.click("#play")
        self.click("#play")
        self.assertTrue(self.js("get('flight',null)"))
        self.assertTrue(self.page.locator("#resume").is_enabled())
        self.click("#resume")
        expect(self.page.locator("#play")).to_have_text("Продолжить")


if __name__ == "__main__":
    unittest.main(verbosity=2)
