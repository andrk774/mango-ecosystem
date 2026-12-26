import os
import tempfile
import sys
import unittest
import json
import io
import zipfile
import sqlite3
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
TMP = tempfile.TemporaryDirectory()
os.environ.update(
    WORKSPACE_HOME=TMP.name,
    WORKSPACE_HTTPS="0",
    OLLAMA_URL="",
    MANGO_CLIENT_ID="",
    GITHUB_TOKEN="",
)
import main  # noqa: E402
import store as s  # noqa: E402
import files  # noqa: E402
import assist  # noqa: E402
import worker  # noqa: E402
import identity  # noqa: E402
import manage  # noqa: E402
import bridge  # noqa: E402


def zipped(content):
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for k, v in content.items():
            z.writestr(k, v)
    return b.getvalue()


class Workspace(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory()
        self.addCleanup(td.cleanup)
        s.HOME = Path(td.name)
        s.setup()
        self.a, self.b = [
            TestClient(main.app, headers={"X-Mango": "1"}) for _ in range(2)
        ]
        for c, name in [(self.a, "anna"), (self.b, "boris")]:
            s.account(name, "just-for-tests-123")
            self.assertEqual(
                c.post(
                    "/api/login", json=dict(name=name, password="just-for-tests-123")
                ).status_code,
                200,
            )
        self.id = self.a.post("/api/projects", json={"title": "Остров"}).json()["id"]
        self.u = "/api/projects/" + self.id
        self.file = dict(path="note.txt", text="hello", rev=1)

    def test_roles(self):
        for path in ("", "/export", "/versions/1", "/jobs"):
            self.assertEqual(self.b.get(self.u + path).status_code, 404)
        self.assertEqual(self.b.put(self.u + "/files", json=self.file).status_code, 404)
        for level, status in [("read", 403), ("edit", 200), ("remove", 404)]:
            self.assertEqual(
                self.a.post(
                    self.u + "/members", json=dict(name="boris", role=level)
                ).status_code,
                200,
            )
            self.assertEqual(
                self.b.put(self.u + "/files", json=self.file).status_code, status
            )
            self.assertNotEqual(
                self.b.post(
                    self.u + "/members", json=dict(name="anna", role="remove")
                ).status_code,
                200,
            )

    def test_revisions(self):
        for status in (200, 409):
            self.assertEqual(
                self.a.put(self.u + "/files", json=self.file).status_code, status
            )
        self.assertEqual(
            self.a.post(self.u + "/restore", json=dict(rev=2, target=1)).status_code,
            200,
        )
        self.assertNotIn("note.txt", self.a.get(self.u).json()["files"])
        self.assertIn("note.txt", self.a.get(self.u + "/versions/2").json()["files"])

    def test_no_implicit_sharing(self):
        q = self.a.post("/api/projects", json={"title": "Отдельный"}).json()["id"]
        self.a.put(self.u + "/files", json=self.file)
        self.assertNotIn("note.txt", self.a.get("/api/projects/" + q).json()["files"])
        self.assertEqual(
            self.a.post(
                self.u + "/members", json=dict(name="anna", role="remove")
            ).status_code,
            400,
        )

    def test_untrusted_zip(self):
        for f in [
            "../c",
            "/a",
            "a\\b",
            ".git/config",
            ".env",
            "x/.env.local",
            "key.pem",
            "a/../b",
            "x//y",
            ".ssh/id_rsa",
            "a\x01b",
        ]:
            with self.assertRaises(ValueError, msg=f):
                files.unpack(zipped({f: "test"}))
        info = zipfile.ZipInfo("link")
        info.external_attr = 0o120777 << 16
        with self.assertRaises(ValueError):
            files.unpack(zipped({info: "/root"}))

    def test_local(self):
        with patch("socket.create_connection", side_effect=AssertionError):
            r = self.a.post(
                self.u + "/ask",
                json=dict(rev=1, path="main.py", question="Объясни", provider="local"),
            )
        self.assertEqual(r.status_code, 200, r.text)
        self.assertIn("main.py", r.json()["answer"])
        self.assertEqual(self.a.get(self.u).json()["rev"], 1)

    def test_csrf(self):
        self.assertEqual(
            self.a.post(
                self.u + "/members",
                headers={"Origin": "https://not.example"},
                json={"name": "boris", "role": "edit"},
            ).status_code,
            403,
        )
        self.assertEqual(self.a.post("/api/logout").status_code, 200)
        self.assertEqual(self.a.get(self.u).status_code, 401)

    def ask(self, provider="shell", client=None, confirm=True):
        return (client or self.a).post(
            self.u + "/ask",
            json=dict(
                provider=provider,
                confirm=confirm,
                question="python main.py",
                rev=1,
                path="main.py",
            ),
        )

    def test_queue(self):
        self.assertEqual(self.ask().status_code, 503)
        manage.take({})
        self.assertEqual(self.ask(confirm=False).status_code, 403)
        job = self.ask().json()
        self.assertEqual(job["status"], "queued")
        claimed = manage.take({})
        self.assertEqual(claimed["id"], job["id"])
        self.assertIsNone(manage.take({}))
        self.assertIsNone(
            self.a.get(self.u + "/jobs?known=" + job["id"] + ".running").json()
        )
        self.assertEqual(
            self.b.get(self.u + "/jobs?known=" + job["id"] + ".running").status_code,
            404,
        )
        self.assertEqual(self.ask().status_code, 409)
        self.assertFalse(manage.finish(dict(claimed, lease="old", error="stale")))
        self.a.post(self.u + "/jobs/" + job["id"] + "/cancel").raise_for_status()
        self.assertFalse(
            manage.finish(dict(claimed, result=["ignored", None, None, 0]))
        )
        self.ask().raise_for_status()
        active = manage.take({})
        self.assertTrue(manage.finish(dict(active, result=["hello", None, None, 0])))
        self.assertFalse(manage.finish(dict(active, error="duplicate")))
        self.assertEqual(self.a.get(self.u + "/jobs").json()[0]["answer"], "hello")

    def test_late_job_discard(self):
        manage.take({})
        self.a.post(
            self.u + "/members", json=dict(name="boris", role="edit")
        ).raise_for_status()
        self.ask(client=self.b).raise_for_status()
        job = manage.take({})
        self.a.post(
            self.u + "/members", json=dict(name="boris", role="remove")
        ).raise_for_status()
        self.assertFalse(manage.finish(dict(job, error="revoked")))
        self.ask().raise_for_status()
        job = manage.take({})
        self.a.post(
            self.u + "/delete", json=dict(rev=1, title="Остров")
        ).raise_for_status()
        self.assertFalse(manage.finish(dict(job, error="deleted")))
        self.assertEqual(self.a.get(self.u).status_code, 404)
        with s.db() as c:
            for table in ("jobs", "members", "versions", "events"):
                self.assertEqual(
                    c.execute("SELECT count(*) FROM " + table).fetchone()[0], 0
                )
            self.assertEqual(
                c.execute(
                    "SELECT count(*) FROM usage WHERE project IS NULL"
                ).fetchone()[0],
                2,
            )

    def test_expiry_and_concurrent_change(self):
        manage.take({})
        self.ask().raise_for_status()
        job = manage.take({})
        with patch.object(s, "now", return_value=s.now() + 260):
            self.assertEqual(
                self.a.get(self.u + "/jobs").json()[0]["status"], "expired"
            )
        self.assertFalse(manage.finish(dict(job, error="late")))
        self.ask().raise_for_status()
        job = manage.take({})
        self.a.put(self.u + "/files", json=self.file).raise_for_status()
        self.assertFalse(manage.finish(dict(job, error="late")))

    def test_backup(self):
        import contextlib

        manage.take({})
        self.ask().raise_for_status()
        manage.take({})
        saved = manage.backup()
        with contextlib.closing(sqlite3.connect(saved)) as c:
            self.assertEqual(c.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(
                c.execute("SELECT count(*) FROM sessions").fetchone()[0], 0
            )
            self.assertEqual(
                c.execute("SELECT status FROM jobs").fetchone()[0], "cancelled"
            )
        self.assertEqual(self.a.get(self.u + "/jobs").json()[0]["status"], "running")
        restore = s.HOME / "restored"
        restore.mkdir()
        with self.assertRaises(ValueError):
            manage.restore(saved)
        with patch.object(s, "HOME", restore):
            manage.restore(saved)
            s.setup()
            self.assertEqual(self.a.get(self.u).status_code, 401)
            self.a.post(
                "/api/login", json=dict(name="anna", password="just-for-tests-123")
            ).raise_for_status()
            self.assertEqual(self.a.get(self.u).json()["files"], files.SAMPLE)

    def test_ide_copy(self):
        root = s.HOME / "source"
        root.mkdir()
        src = root / "test.txt"
        src.write_text("initial")
        (root / ".env").write_text("private")
        data = bridge.snapshot(root)
        self.assertEqual(data, {"test.txt": "initial"})
        diff = {"test.txt": "change", "notes.md": "yes"}
        self.assertEqual(list(bridge.compare(data, diff)), ["+ notes.md", "~ test.txt"])
        archive = s.HOME / "copy.zip"
        archive.write_bytes(files.pack(diff))
        with self.assertRaises(FileExistsError):
            bridge.new_copy(archive, root)
        self.assertEqual(
            bridge.snapshot(bridge.new_copy(archive, s.HOME / "new")), diff
        )
        self.assertEqual(src.read_text(), "initial")
        (root / "link").symlink_to(src)
        with self.assertRaises(ValueError):
            bridge.snapshot(root)

    def test_zip_limits(self):
        for payload in [
            {"too": "x" * (files.LIMIT + 1)},
            {"A/x": "text", "a": "test"},
            {"NUL.txt": "x"},
            {"a": "\0"},
            {"x": "-----BEGIN PRIVATE KEY-----"},
        ]:
            with self.assertRaises(ValueError):
                files.unpack(zipped(payload))
        self.assertEqual(files.unpack(zipped({"repo-main/a": "q"}), True), {"a": "q"})
        for invalid in ["owner/repo/..", "http://example.org", "owner/repo?q", "test"]:
            with self.assertRaises(ValueError):
                files.github(invalid, "main")
        self.a.post(
            "/api/import?title=ok", content=zipped({"a.txt": "test"})
        ).raise_for_status()

    def test_local_model_and_usage(self):
        with (
            patch.dict(
                os.environ, OLLAMA_URL="http://localhost:11434", DAILY_TASKS="1"
            ),
            patch.object(
                assist, "ollama", return_value=("text", 100, 4, None)
            ) as model,
        ):
            self.assertEqual(self.ask("ollama", confirm=False).status_code, 403)
            model.assert_not_called()
            self.assertEqual(self.ask("ollama").json()["answer"], "text")
            self.assertEqual(model.call_args.args[2], files.SAMPLE["main.py"])
            self.assertEqual(self.ask("local").status_code, 429)
            usage = self.a.get(self.u).json()["usage"][0]
            self.assertEqual(
                (usage["input"], usage["output"], usage["priced"]), (100, 4, 0)
            )

    def test_cloud(self):
        cfg = {"claude": "test"}
        manage.take(cfg)
        with patch.dict(os.environ, CLOUD_USERS="", DAILY_CLOUD_TASKS="1"):
            self.assertEqual(self.ask("claude").status_code, 503)
            os.environ["CLOUD_USERS"] = "anna,boris"
            self.a.post(
                self.u + "/members", json=dict(name="boris", role="edit")
            ).raise_for_status()
            self.assertEqual(self.ask("claude", self.b).status_code, 403)
            self.assertEqual(self.ask("claude", confirm=False).status_code, 403)
            self.ask("claude").raise_for_status()
            job = manage.take(cfg)
            self.assertNotIn("settings.json", job["payload"])
            self.assertIn("greet", job["payload"])
            result = worker.parse(
                "claude",
                json.dumps(
                    dict(
                        result="answer",
                        total_cost_usd=0.01,
                        usage={"input_tokens": 20, "output_tokens": 1},
                    )
                ),
            )
            self.assertTrue(manage.finish(dict(job, result=result)))
            self.assertEqual(self.ask("claude").status_code, 429)
            self.assertEqual(self.a.get(self.u).json()["cloudToday"], 1)
            self.assertEqual(self.a.get(self.u).json()["usage"][0]["cost"], 0.01)

    def test_cloud_access_rechecked_before_dispatch(self):
        cfg = {"claude": "test"}
        manage.take(cfg)
        with patch.dict(os.environ, CLOUD_USERS="anna", DAILY_CLOUD_TASKS="2"):
            for change in ({"CLOUD_USERS": "boris"}, {"DAILY_CLOUD_TASKS": "0"}):
                self.ask("claude").raise_for_status()
                with patch.dict(os.environ, change), patch.object(s, "read") as read:
                    self.assertIsNone(manage.take(cfg))
                    read.assert_not_called()
                self.assertEqual(
                    self.a.get(self.u + "/jobs").json()[0]["status"], "failed"
                )
            self.assertEqual(self.ask("claude").status_code, 429)
            project = self.a.get(self.u).json()
            self.assertEqual((project["today"], project["cloudToday"]), (2, 2))
            self.assertEqual(project["usage"][0]["priced"], 0)

    def test_cloud_reservation_uses_one_utc_day(self):
        from fastapi import HTTPException

        midnight = (s.now() // 86400 + 1) * 86400
        with patch.dict(os.environ, DAILY_CLOUD_TASKS="1"):
            with s.db(True) as c:
                project = s.role(c, "anna", self.id)
                c.execute(
                    "INSERT INTO usage(id,owner,project,ts,provider,model) VALUES(?,?,?,?,?,?)",
                    ("prior", "anna", self.id, midnight - 2, "claude", "test"),
                )
            args = (project, "anna", "chat", "claude", "main.py", "help", "test")
            # Midnight between reservation and quota validation must not reset the counter.
            with (
                self.assertRaises(HTTPException) as rejected,
                patch.object(s, "now", side_effect=[midnight - 1] + [midnight] * 6),
                s.db(True) as c,
            ):
                assist.enqueue(c, *args)
            self.assertEqual(rejected.exception.status_code, 429)
            with patch.object(s, "now", return_value=midnight), s.db(True) as c:
                self.assertEqual(
                    c.execute("SELECT count(*) FROM usage").fetchone()[0], 1
                )
                self.assertEqual(assist.enqueue(c, *args)["status"], "queued")
                self.assertEqual(assist.cloud_usage(c, "anna", midnight), 1)

    def test_cloud_usage_requires_worker_and_never_counts_a_retry_twice(self):
        cfg = {"claude": "test"}
        manage.take(cfg)
        with patch.dict(os.environ, CLOUD_USERS="anna", DAILY_CLOUD_TASKS="2"):
            task = dict(
                provider="claude", confirm=True, question="help", rev=1, path="main.py"
            )
            self.assertEqual(
                self.a.post(self.u + "/ask", json=dict(task, cost=0)).status_code, 422
            )
            self.assertEqual(self.a.get(self.u).json()["cloudToday"], 0)
            self.ask("claude").raise_for_status()
            job = manage.take(cfg)
            self.assertFalse(
                manage.finish(dict(job, lease="stale", result=["text", 1, 2, 1]))
            )
            self.assertTrue(
                manage.finish(dict(job, result=["text", -1, True, float("inf")]))
            )
            self.assertFalse(manage.finish(dict(job, result=["repeat", 5, 4, 12])))
            usage = self.a.get(self.u).json()["usage"][0]
            self.assertEqual(
                (usage["input"], usage["output"], usage["cost"]), (None, None, None)
            )
            self.assertEqual((usage["requests"], usage["priced"]), (1, 0))
            self.ask("claude").raise_for_status()
            job = manage.take(cfg)
            self.assertTrue(manage.finish(dict(job, result=["text", 0, 4, 0.02])))
            usage = self.a.get(self.u).json()["usage"][0]
            self.assertEqual(
                (usage["input"], usage["output"], usage["cost"]), (0, 4, 0.02)
            )
            self.assertEqual((usage["requests"], usage["priced"]), (2, 1))

    def test_sandbox_arguments(self):
        with patch.dict(os.environ, WORKSPACE_RUNTIME="runsc"):
            args = worker.build("test", "shell", {})
            for value in [
                "--runtime=runsc",
                "--network=none",
                "--read-only",
                "--cap-drop=ALL",
                "65499:65499",
                "--pull=never",
                "--ipc=none",
            ]:
                self.assertIn(value, args)
            for bad in ["--mount", "--privileged", "-v", "-e", "--network=host"]:
                self.assertNotIn(bad, args)
            os.environ["WORKSPACE_RUNTIME"] = "unknown"
            with self.assertRaises(ValueError):
                worker.build("test", "shell", {})
        for key, (token, model) in worker.CLI.items():
            args = worker.build("test", key, {key: model})
            self.assertIn(token, args)
            self.assertEqual([x for x in args if x.endswith("_API_KEY")], [token])
            self.assertNotIn("--mount", args)
        self.assertEqual(
            worker.parse(
                "gemini",
                '{"response":"yes","stats":{"models":{"g":{"tokens":{"prompt":4,"candidates":5}}}}}',
            ),
            ("yes", 4, 5, None),
        )
        self.assertEqual(
            worker.parse(
                "codex",
                '{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}\n{"type":"turn.completed","usage":{"input_tokens":3,"output_tokens":1}}',
            ),
            ("ok", 3, 1, None),
        )

    def test_identity(self):
        import jwt
        from cryptography.hazmat.primitives.asymmetric import rsa
        from urllib.parse import urlsplit, parse_qs

        private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public = dict(
            json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(private.public_key())),
            kid="one",
        )
        issuer = "https://id.example.org/realms/mango-ecosystem"
        origin = "https://workspace.example.org"
        client = "mango-workspace"
        with (
            patch.dict(
                os.environ,
                MANGO_CLIENT_ID=client,
                MANGO_ORIGIN=origin,
                MANGO_CLIENT_SECRET="secret" * 7,
                MANGO_ISSUER=issuer,
            ),
            patch.object(s, "SECURE", True),
        ):
            s.account("remote", subject="sub-123")
            web = TestClient(main.app, base_url=origin, follow_redirects=False)
            for bad in ("nonce", "sub", "aud", "iss", None):
                loc = web.get("/auth/start").headers["location"]
                query = parse_qs(urlsplit(loc).query)
                self.assertEqual(query["code_challenge_method"], ["S256"])
                claims = dict(
                    sub="sub-123",
                    iss=issuer,
                    aud=client,
                    nonce=query["nonce"][0],
                    iat=s.now(),
                    exp=s.now() + 60,
                )
                if bad:
                    claims[bad] = "wrong"
                token = jwt.encode(
                    claims, private, algorithm="RS256", headers={"kid": "one"}
                )
                uri = "/auth/callback?state=" + query["state"][0] + "&code=x"
                self.assertEqual(self.a.get(uri).status_code, 403)
                with patch.object(
                    identity,
                    "fetch",
                    side_effect=[{"id_token": token}, {"keys": [public]}],
                ) as f:
                    self.assertEqual(web.get(uri).status_code, 403 if bad else 303)
                    verifier = f.call_args_list[0].args[1]["code_verifier"]
                    import base64
                    import hashlib

                    self.assertEqual(
                        base64.urlsafe_b64encode(
                            hashlib.sha256(verifier.encode()).digest()
                        )
                        .decode()
                        .rstrip("="),
                        query["code_challenge"][0],
                    )
                self.assertEqual(web.get(uri).status_code, 403)
            self.assertEqual(web.get("/api/me").json()["user"], "remote")
