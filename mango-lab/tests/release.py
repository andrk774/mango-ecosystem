"""Offline integration checks. The generated ephemeral key and output stay in a temporary folder."""

import hashlib
import json
import sys
import subprocess as sp
import tempfile
from pathlib import Path
from urllib import request, error
import os

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "mqtt"))
sys.path.insert(0, str(root / "tools"))
from sign_lamp import package
from bridge import packets, metric

assert metric('{"counter":4}', "counter") == 4
for invalid in [
    "null",
    "{}",
    '{"counter":true}',
    '{"counter":1e500}',
    '{"counter":"4"}',
    "NaN",
    "broken",
]:
    assert metric(invalid, "counter") is None
for kind, name, prefix in [
    ("iot", "d1234567890123456", "dev/d1234567890123456"),
    ("ha", "desk", "mangolab/desk"),
]:
    values = packets(kind, name, "counter", 3, True)
    assert values[1] == (prefix + "/counter", "3")
    assert not any("/set" in k for k, v in values)
    assert values[-1][1] in ("ready", "online")
    assert packets(kind, name, "counter", None, False)[-1][1] in ("lost", "offline")
    json.loads(values[0][1])
print("Bridge · metric validation, HA and IoT packet fixtures OK")
base = "http://127.0.0.1:" + os.getenv("MANGO_PORT", "8790")


def reject(path, payload, status, origin=base):
    req = request.Request(
        base + path,
        data=json.dumps(payload).encode(),
        headers={"Origin": origin, "Content-Type": "application/json"},
    )
    try:
        request.urlopen(req)
    except error.HTTPError as e:
        assert e.code == status
        return e.read()
    raise AssertionError("expected rejection")


reject("/compile", {}, 403, "https://example.com")
reject("/accessory", {"name":"MangoGate"}, 403, "https://example.com")
reject("/accessory", {"name":"unknown"}, 400)
reject("/compile", {"board": "dev", "nodes": []}, 400)
if os.getenv("CHECK_NO_GEMINI"):
    assert b"GEMINI_API_KEY" in reject("/assistant", {"text": "test"}, 400)
print("Build service · invalid origins and graphs rejected")
if len(sys.argv) > 1:
    image = Path(sys.argv[1])
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        key = tmp / "sign.pem"
        sp.run(
            [
                "openssl",
                "genpkey",
                "-algorithm",
                "RSA",
                "-pkeyopt",
                "rsa_keygen_bits:2048",
                "-out",
                key,
            ],
            check=True,
            stderr=sp.DEVNULL,
        )
        pub = tmp / "pub.pem"
        sp.run(["openssl", "pkey", "-in", key, "-pubout", "-out", pub], check=True)
        package(image, 2, key, tmp / "files")
        msg, sig = (tmp / "files" / "lamp.txt").read_text().splitlines()
        assert msg.split()[-1] == hashlib.sha256(image.read_bytes()).hexdigest()
        raw = tmp / "sig"
        raw.write_bytes(bytes.fromhex(sig))
        for content, valid in [(msg, True), (msg + "x", False)]:
            result = sp.run(
                ["openssl", "dgst", "-sha256", "-verify", pub, "-signature", raw],
                input=content.encode(),
                capture_output=True,
            )
            assert (result.returncode == 0) == valid
        try:
            package(image.with_suffix(".merged.bin"), 2, key, tmp / "bad")
        except ValueError:
            pass
        else:
            raise AssertionError("unexpected merged image")
    print("Lamp OTA · signature, negative fixture and full image rejection OK")
