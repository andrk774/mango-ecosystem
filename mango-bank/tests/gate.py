"""Local preview checks. Never publishes or reads a production database."""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run():
    owner = os.getenv("BANK_RELEASE_OWNER", "").strip()
    if not owner:
        sys.exit("Требуется BANK_RELEASE_OWNER")
    with tempfile.TemporaryDirectory() as tmp:
        env = {
            "BANK_HOME": tmp,
            "PAYMENT_MODE": "offline",
            "PATH": os.environ["PATH"],
            "PYTHONDONTWRITEBYTECODE": "1",
        }
        if os.name == "nt":
            env["SystemRoot"] = os.environ["SystemRoot"]

        def check(*args, out=False):
            return subprocess.run(
                [sys.executable, *args],
                cwd=ROOT,
                env=env,
                text=True,
                check=True,
                capture_output=out,
            )

        check("-m", "unittest", "discover", "-s", "tests", "-v")
        check("manage.py", "demo", out=True)
        check("manage.py", "backup", "release.sqlite")
        v = json.loads(
            check(
                "manage.py", "drill", str(Path(tmp) / "release.sqlite"), out=True
            ).stdout
        )
        if v["totals"]["ledger"][0] < 4:
            sys.exit("Проверка восстановления не пройдена")
        print(
            json.dumps(
                {"owner": owner, "restore": v, "release": "preview"}, ensure_ascii=False
            )
        )


if __name__ == "__main__":
    run()
