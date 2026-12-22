"""Create a signed release for a private HTTPS directory. Never package credentials."""

import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile


def package(image, version, key, out):
    if not 1 <= version <= 2**31 - 1:
        raise ValueError("OTA_BUILD must be positive")
    data = image.read_bytes()
    if (
        not 1024 <= len(data) <= 1310720
        or data[0] != 0xE9
        or data[12:14] != b"\0\0"
        or data[32:36] != bytes.fromhex("3254cdab")
    ):
        raise ValueError("Expected ESP32 application .ino.bin (not a merged image)")
    manifest = f"mango-lamp-esp32 {version} {len(data)} {hashlib.sha256(data).hexdigest()}".encode()
    signature = subprocess.run(
        ["openssl", "dgst", "-sha256", "-sign", str(key)],
        input=manifest,
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    if len(signature) != 256:
        raise ValueError("Use an RSA-2048 signing key")
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (out / f"lamp-{version}.bin").open("xb") as stream:
        stream.write(data)
    with tempfile.NamedTemporaryFile(dir=out, delete=False) as stream:
        stream.write(manifest + b"\n" + signature.hex().encode() + b"\n")
    os.replace(stream.name, out / "lamp.txt")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("image", type=Path)
    parser.add_argument("version", type=int)
    parser.add_argument("key", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    package(args.image, args.version, args.key, args.out)
