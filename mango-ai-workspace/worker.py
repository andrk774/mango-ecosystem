"""Standalone host process. No web access to Docker, tested with rootless Engine."""

import argparse
import os
import subprocess
import sys
import threading
import json
import time
import secrets
import math
from pathlib import Path

PYTHON = (
    "python@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2"
)
CLI = {
    "claude": ("ANTHROPIC_API_KEY", "claude-sonnet-4-6"),
    "codex": ("OPENAI_API_KEY", "gpt-5.4"),
    "gemini": ("GEMINI_API_KEY", "gemini-2.5-flash"),
}
# Executed exclusively by a fixed Python image. No host or application directories mounted.
BOOT = r"""
import json,sys,os,subprocess,tempfile,resource
from pathlib import Path
os.chdir('/job')
job=json.load(sys.stdin)
for k,v in job['files'].items():
 p=Path(k)
 if not k or p.is_absolute() or '..' in p.parts or '\\' in k:sys.exit(2)
 p.parent.mkdir(parents=True,exist_ok=True)
 with p.open('x') as f:f.write(v)
for key,value in [('CPU',8),('AS',128*1024**2),('FSIZE',65536),('NOFILE',64),('CORE',0)]:
 resource.setrlimit(getattr(resource,'RLIMIT_'+key),(value,value))
with tempfile.TemporaryFile(dir='/job') as out:
 r=subprocess.run(['/bin/sh','-c',job['command']],stdin=subprocess.DEVNULL,stdout=out,stderr=subprocess.STDOUT,env={'HOME':'/job','TMPDIR':'/job','PATH':'/usr/local/bin:/usr/bin:/bin','LANG':'C.UTF-8','PYTHONDONTWRITEBYTECODE':'1'})
 out.seek(0)
 result=out.read(48000).decode('utf8','replace')
 print(json.dumps([r.returncode,result]))
"""


def available():
    cfg = {}
    if os.getenv("WORKSPACE_CLOUD") != "1":
        return cfg
    for key, (secret, model) in CLI.items():
        if (
            os.environ.get(secret)
            and subprocess.run(
                ["docker", "image", "inspect", "mango-assist-" + key + ":0.1.0"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            ).returncode
            == 0
        ):
            cfg[key] = os.getenv(key.upper() + "_MODEL", model)
    return cfg


def parse(key, output):
    if key == "shell":
        code, text = json.loads(output)
        return (f"{text}\nКод выхода: {code}", None, None, 0)
    if key == "codex":
        events = [json.loads(line) for line in output.splitlines() if line.strip()]
        text = "\n".join(
            e["item"]["text"]
            for e in events
            if e.get("type") == "item.completed"
            and e["item"].get("type") == "agent_message"
        )
        usage = next((e["usage"] for e in events if e["type"] == "turn.completed"), {})
        return text, usage.get("input_tokens"), usage.get("output_tokens"), None
    data = json.loads(output)
    if key == "claude":
        if data.get("is_error"):
            raise ValueError()
        usage = data.get("usage", {})
        return (
            data["result"],
            usage.get("input_tokens"),
            usage.get("output_tokens"),
            data.get("total_cost_usd"),
        )
    usage = [
        m.get("tokens", {}) for m in data.get("stats", {}).get("models", {}).values()
    ]
    return (
        data["response"],
        sum(e.get("prompt", 0) for e in usage) if usage else None,
        sum(e.get("candidates", 0) for e in usage) if usage else None,
        None,
    )


def build(name, key, cfg):
    args = [
        "docker",
        "run",
        "--pull=never",
        "--rm",
        "-i",
        "--name",
        name,
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges:true",
        "--ipc=none",
        "--user",
        "65499:65499",
        "--ulimit",
        "nofile=256:256",
        "--ulimit",
        "core=0:0",
        "--log-driver=none",
    ]
    runtime = os.getenv("WORKSPACE_RUNTIME", "")
    if runtime:
        if runtime not in ("runsc", "kata", "kata-runtime"):
            raise ValueError("Неизвестный runtime")
        args.append("--runtime=" + runtime)
    if key == "shell":
        return args + [
            "--network=none",
            "--memory=192m",
            "--cpus=0.5",
            "--pids-limit=12",
            "--ulimit",
            "nproc=12:12",
            "--tmpfs",
            "/job:rw,noexec,nosuid,nodev,size=16m,mode=1777",
            PYTHON,
            "python",
            "-I",
            "-B",
            "-c",
            BOOT,
        ]
    secret, _ = CLI[key]
    model = cfg[key]
    commands = {
        "claude": [
            "claude",
            "-p",
            "--model",
            model,
            "--tools",
            "",
            "--no-session-persistence",
            "--max-budget-usd",
            os.getenv("CLAUDE_REQUEST_USD", "0.50"),
            "--output-format",
            "json",
        ],
        "gemini": [
            "gemini",
            "-m",
            model,
            "--approval-mode",
            "plan",
            "--output-format",
            "json",
            "-p",
            "Ответь по тексту со стандартного ввода. Без вызовов инструментов.",
        ],
        "codex": [
            "codex",
            "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "--sandbox",
            "read-only",
            "--json",
            "-m",
            model,
            "-",
        ],
    }
    return (
        args
        + [
            "--network=bridge",
            "--memory=768m",
            "--cpus=1",
            "--pids-limit=64",
            "--tmpfs",
            "/tmp:rw,nosuid,nodev,size=96m,mode=1777",
            "--workdir",
            "/tmp",
            "-e",
            "HOME=/tmp",
            "-e",
            secret,
            "mango-assist-" + key + ":0.1.0",
        ]
        + commands[key]
    )


def execute(job, cfg):
    key = job["provider"]
    name = "maw-" + secrets.token_hex(12)
    payload = job["payload"]
    raw = (
        json.dumps(payload, ensure_ascii=False) if key == "shell" else payload
    ).encode()
    args = build(name, key, cfg)
    proc = subprocess.Popen(
        args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
    )
    buf = bytearray()

    def exchange():
        try:
            proc.stdin.write(raw)
            proc.stdin.close()
        except BrokenPipeError:
            pass
        while part := proc.stdout.read(32768):
            if len(buf) < 1048576:
                buf.extend(part)

    thread = threading.Thread(target=exchange, daemon=True)
    thread.start()
    try:
        proc.wait(timeout=20 if key == "shell" else 120)
        thread.join(3)
        if proc.returncode or thread.is_alive() or len(buf) > 1048576:
            raise ValueError()
        result = parse(key, buf.decode())
        if not result[0].strip() or len(result[0]) > 65536:
            raise ValueError()
        if key != "shell" and os.environ[CLI[key][0]] in result[0]:
            raise ValueError()
        if result[3] is not None and (not math.isfinite(result[3]) or result[3] < 0):
            raise ValueError()
        return result
    finally:
        if proc.poll() is None:
            proc.kill()
            subprocess.run(
                ["docker", "rm", "-f", name],
                timeout=10,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            proc.wait()
        thread.join(1)
        proc.stdout.close()
        if not proc.stdin.closed:
            proc.stdin.close()


def run(container=None, once=False):
    """The host chooses its own destination, image and credentials."""
    if container:
        if container not in ("mango-ai-workspace-web-1", "mango-store-workspace"):
            raise ValueError("Проверьте имя контейнера")
        base = ["docker", "exec", "-i", container, "python", "manage.py"]
    else:
        base = [sys.executable, str(Path(__file__).resolve().with_name("manage.py"))]

    def invoke(op, d=None):
        r = subprocess.run(
            base + [op],
            input=json.dumps(d).encode(),
            capture_output=True,
            timeout=30,
            check=True,
        )
        if r.stdout.strip():
            return json.loads(r.stdout)

    subprocess.run(
        ["docker", "image", "inspect", PYTHON], check=True, stdout=subprocess.DEVNULL
    )
    cfg = available()
    while True:
        try:
            job = invoke("take", cfg)
            if job:
                report = {"id": job["id"], "lease": job["lease"]}
                try:
                    report["result"] = execute(job, cfg)
                except subprocess.TimeoutExpired:
                    report["error"] = "Время ожидания истекло. Повтор не выполнялся."
                except (
                    ValueError,
                    TypeError,
                    KeyError,
                    OSError,
                    subprocess.SubprocessError,
                ):
                    report["error"] = (
                        "Ошибка исполнителя. Проверьте локальный образ и конфигурацию."
                    )
                invoke("finish", report)
        except (OSError, ValueError, subprocess.SubprocessError):
            if once:
                raise
            print("Очередь временно недоступна", file=sys.stderr, flush=True)
        if once:
            return
        time.sleep(3)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--container")
    parser.add_argument("--once", action="store_true")
    options = parser.parse_args()
    run(options.container, options.once)
