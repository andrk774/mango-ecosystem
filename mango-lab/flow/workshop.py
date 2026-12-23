"""Build and verify a local Arduino Nano workshop for a matching OS and CPU."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile


def checksum(path):
    with path.open("rb") as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
        return digest.hexdigest()


def manifest(root):
    return {
        str(path.relative_to(root)): checksum(path)
        for path in sorted(root.rglob("*"))
        if path.is_file() and path != root / "SHA256.json"
    }


def pack(root, source, cli):
    root.mkdir(parents=True)
    for package in ("arduino", "builtin"):
        path = Path("packages", package)
        shutil.copytree(source / path, root / "data" / path)
    for index in ("library_index.json", "package_index.json"):
        for filename in (index, index + ".sig"):
            if (source / filename).is_file():
                shutil.copy2(source / filename, root / "data" / filename)
    shutil.copy2(cli, root / Path(cli).name)
    shutil.copy2(__file__, root / "workshop.py")
    (root / "host.txt").write_text(platform.system() + " " + platform.machine())
    sketch = root / "Lamp"
    sketch.mkdir()
    (sketch / "Lamp.ino").write_text(
        "void setup(){pinMode(2,INPUT_PULLUP);pinMode(3,OUTPUT);}\n"
        "void loop(){digitalWrite(3,!digitalRead(2));delay(10);}\n"
    )
    (root / "SHA256.json").write_text(json.dumps(manifest(root), indent=2))


def verify(root):
    expected = json.loads((root / "SHA256.json").read_text())
    actual = manifest(root)
    errors = [
        name
        for name in expected.keys() | actual.keys()
        if expected.get(name) != actual.get(name)
    ]
    if errors:
        raise ValueError("SHA256: " + ", ".join(errors[:8]))
    if (root / "host.txt").read_text() != platform.system() + " " + platform.machine():
        raise ValueError("Host mismatch")
    cli = root / ("arduino-cli.exe" if os.name == "nt" else "arduino-cli")
    with tempfile.TemporaryDirectory() as tmp:
        temp = Path(tmp)
        shutil.copytree(root / "data", temp / "data")
        env = {
            key: value
            for key, value in os.environ.items()
            if key in ("PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "LANG")
        }
        env.update(
            HOME=tmp,
            ARDUINO_DIRECTORIES_DATA=str(temp / "data"),
            ARDUINO_DIRECTORIES_USER=str(temp / "user"),
            ARDUINO_BUILD_CACHE_PATH=str(temp / "cache"),
            ARDUINO_UPDATER_ENABLE_NOTIFICATION="false",
        )
        subprocess.run(
            [
                str(cli),
                "compile",
                "--clean",
                "--fqbn",
                "arduino:avr:nano",
                "--build-path",
                str(temp / "build"),
                str(root / "Lamp"),
            ],
            env=env,
            cwd=tmp,
            check=True,
        )
        image = temp / "build" / "Lamp.ino.hex"
        print(len(expected), "verified files · Lamp.ino.hex", checksum(image))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, help="new kit directory")
    parser.add_argument(
        "--data", type=Path, default=os.getenv("ARDUINO_DIRECTORIES_DATA")
    )
    args = parser.parse_args()
    if args.pack:
        binary = shutil.which("arduino-cli")
        if not binary or not args.data:
            parser.error("Need arduino-cli on PATH and --data <Arduino data>")
        pack(args.pack.resolve(), args.data.resolve(), binary)
        verify(args.pack.resolve())
    else:
        verify(Path(__file__).resolve().parent)

