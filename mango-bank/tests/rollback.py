"""Exercise upgrade and rollback using the previous, unmodified source tree."""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OLD = Path(sys.argv[1]).resolve(strict=True)
CHECK = """
import os, main, store
from fastapi.testclient import TestClient
with TestClient(main.app,headers={'X-Mango':'1'}) as client:
    assert client.get('/health').json()['version']==os.environ['EXPECTED']
    client.post('/api/login',json=dict(name="alex",password=os.environ['DEMO_PASSWORD'])).raise_for_status()
    result=client.get('/api/state').json()
    assert result['user']['merchant']
    print(result['balance'])
"""
with tempfile.TemporaryDirectory() as tmp:
    env = dict(
        PATH=os.environ["PATH"],
        PAYMENT_MODE="offline",
        BANK_HOME=tmp,
        PYTHONDONTWRITEBYTECODE="1",
    )

    def run(root, *args):
        return subprocess.check_output(
            [sys.executable, *args], text=True, cwd=root, env=env
        ).strip()

    env["DEMO_PASSWORD"] = dict(
        x.split() for x in run(OLD, "manage.py", "demo").splitlines()
    )["alex"]
    env["EXPECTED"] = "0.3.0"
    total = run(OLD, "-c", CHECK)
    run(OLD, "manage.py", "backup", "rollback.sqlite")
    env["EXPECTED"] = "0.4.0"
    assert run(ROOT, "-c", CHECK) == total
    dest = Path(tmp) / "rollback"
    record = json.loads(
        run(OLD, "manage.py", "restore", str(Path(tmp) / "rollback.sqlite"), str(dest))
    )
    env["BANK_HOME"] = str(dest)
    env["EXPECTED"] = "0.3.0"
    assert run(OLD, "-c", CHECK) == total
    print(
        "PASS 0.3.0 snapshot -> 0.4.0 migration -> 0.3.0 isolated offline login + balance"
    )
