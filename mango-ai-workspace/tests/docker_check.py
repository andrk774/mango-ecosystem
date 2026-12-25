"""Requires a free default container name, prebuilt images and Docker Compose v2."""

import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import httpx

ROOT = Path(__file__).resolve().parents[1]
NAME = "mango-ai-workspace-web-1"


def check():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    # A unique project creates a fresh network and volume. Never reuse a live web container.
    project = "maw-test-" + secrets.token_hex(8)
    env = {
        **os.environ,
        "WORKSPACE_PORT": str(port),
        "WORKSPACE_HTTPS": "0",
        "WORKSPACE_CLOUD": "0",
        "OLLAMA_URL": "",
        "MANGO_CLIENT_SECRET": "",
        "CLOUD_USERS": "",
        "DAILY_TASKS": "10",
    }

    def run(*cmd, raw=None):
        return subprocess.check_output(
            cmd, env=env, input=raw, text=True, cwd=ROOT, timeout=120
        ).strip()

    def once():
        run(sys.executable, "worker.py", "--container", NAME, "--once")

    if run("docker", "ps", "-aq", "--filter", "name=^/" + NAME + "$"):
        raise RuntimeError("Тест требует свободного имени " + NAME)
    with tempfile.TemporaryDirectory() as tmp:
        cfg = Path(tmp) / "test.yaml"
        cfg.write_text(
            json.dumps({"services": {"web": {"container_name": NAME, "restart": "no"}}})
        )
        compose = [
            "docker",
            "compose",
            "--env-file",
            os.devnull,
            "-f",
            "compose.yaml",
            "-f",
            str(cfg),
            "-p",
            project,
        ]
        try:
            run(
                *compose,
                "up",
                "-d",
                "--no-build",
                "--pull",
                "never",
                "--wait",
                "--wait-timeout",
                "45",
            )
            info = json.loads(run("docker", "inspect", NAME))[0]
            assert info["Config"]["Labels"]["com.docker.compose.project"] == project
            assert info["HostConfig"]["ReadonlyRootfs"]
            assert [
                (m["Type"], m["Destination"])
                for m in info["Mounts"]
                if m["Type"] != "tmpfs"
            ] == [("volume", "/state")]
            pw = secrets.token_urlsafe(22)
            run(
                "docker",
                "exec",
                "-i",
                NAME,
                "python",
                "manage.py",
                "user",
                "tester",
                "--stdin",
                raw=pw + "\n",
            )
            once()
            with httpx.Client(
                base_url=f"http://127.0.0.1:{port}",
                headers={"X-Mango": "1"},
                trust_env=False,
            ) as c:
                c.post(
                    "/api/login", json={"name": "tester", "password": pw}
                ).raise_for_status()
                assert c.get("/api/me").json()["online"]

                def create(title):
                    return (
                        "/api/projects/"
                        + c.post("/api/projects", json={"title": title}).json()["id"]
                    )

                a, b = create("Первый"), create("Второй")
                c.put(
                    a + "/files",
                    json={"path": "only-first.txt", "text": "local", "rev": 1},
                ).raise_for_status()

                def command(url, rev, cmd):
                    rec = c.post(
                        url + "/ask",
                        json=dict(
                            path="main.py",
                            provider="shell",
                            rev=rev,
                            confirm=True,
                            question=cmd,
                        ),
                    )
                    rec.raise_for_status()
                    once()
                    rows = c.get(url + "/jobs").json()
                    assert len(rows) == 1 and rows[0]["id"] == rec.json()["id"]
                    answer = rows[0]["answer"]
                    assert rows[0]["status"] == "done" and "Код выхода: 0" in answer, (
                        answer
                    )
                    return answer

                first = command(
                    a,
                    2,
                    "test -f only-first.txt && echo temp > ephemeral && python main.py && id -u",
                )
                assert "Привет, Mango!" in first and "65499" in first
                second = command(
                    b,
                    1,
                    "test ! -e only-first.txt && test ! -e ephemeral && test ! -e /state && test ! -S /var/run/docker.sock && python -c 'import socket; print(socket.if_nameindex())'",
                )
                assert "'lo'" in second and "eth0" not in second, second
                assert "ephemeral" not in c.get(a).json()["files"]
                assert not c.get(a + "/jobs").json()[0]["answer"].startswith("test")
                backup = run("docker", "exec", NAME, "python", "manage.py", "backup")
                assert backup.startswith("/state/backups/")
                print(
                    "PASS Docker Compose, worker, isolated project files, uid 65499, loopback only, no state mount, backup"
                )
        finally:
            run(*compose, "down", "-v", "--timeout", "4")


if __name__ == "__main__":
    check()
