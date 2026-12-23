"""Linux package rehearsal. Test identities exist only in the temporary directory."""

import hashlib
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def run(*cmd, **kw):
    return subprocess.run(cmd, check=True, **kw)


def windows(folder, exe):
    key, cert = folder / "local.key", folder / "local.pem"
    run(
        "openssl",
        "req",
        "-new",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        key,
        "-out",
        cert,
        "-days",
        "1",
        "-subj",
        "/CN=Studio Local Test",
        "-addext",
        "extendedKeyUsage=codeSigning",
        stderr=subprocess.PIPE,
    )
    signed = folder / "test.exe"
    run(
        "osslsigncode",
        "sign",
        "-h",
        "sha256",
        "-key",
        key,
        "-certs",
        cert,
        "-in",
        exe,
        "-out",
        signed,
    )
    run(
        "osslsigncode", "verify", "-CAfile", cert, "-in", signed, stdout=subprocess.PIPE
    )
    print("Windows PE Authenticode with temporary test identity OK", flush=True)


def android(folder):
    shutil.copytree("fpv/native", folder / "fpv/native")
    shutil.copy("Mango-Studio.html", folder)
    env = dict(
        os.environ,
        MANGO_PASS=secrets.token_hex(17),
        MANGO_KEYSTORE=str(folder / "test.p12"),
        MANGO_ALIAS="local",
    )
    env.pop("MANGO_PREVIOUS_APK", None)
    run(
        "keytool",
        "-genkeypair",
        "-keystore",
        env["MANGO_KEYSTORE"],
        "-storetype",
        "PKCS12",
        "-storepass:env",
        "MANGO_PASS",
        "-alias",
        "local",
        "-keyalg",
        "RSA",
        "-keysize",
        "2048",
        "-validity",
        "1",
        "-dname",
        "CN=Mango Test Only",
        env=env,
    )
    cert = run(
        "keytool",
        "-exportcert",
        "-alias",
        "local",
        "-keystore",
        env["MANGO_KEYSTORE"],
        "-storepass:env",
        "MANGO_PASS",
        env=env,
        stdout=subprocess.PIPE,
    ).stdout
    env["MANGO_CERT_SHA256"] = hashlib.sha256(cert).hexdigest()
    manifest = folder / "fpv/native/android/AndroidManifest.xml"
    text = manifest.read_text()
    code = int(re.search(r'versionCode="(\d+)"', text)[1])
    assert code > 1

    def build(name, expected):
        proc = subprocess.run(
            ["bash", "fpv/native/build.sh", name, "android-release"],
            env=env,
            cwd=folder,
            capture_output=True,
            text=True,
        )
        assert (proc.returncode == 0) == expected, proc.stderr
        if not expected:
            assert "mismatch" in proc.stderr, proc.stderr
        assert (folder / name / "Mango-Studio.apk").is_file() == expected

    manifest.write_text(
        text.replace(f'versionCode="{code}"', f'versionCode="{code-1}"')
    )
    build("previous", True)
    env["MANGO_PREVIOUS_APK"] = str(folder / "previous/Mango-Studio.apk")
    manifest.write_text(text)
    build("current", True)
    env["MANGO_PREVIOUS_APK"] = str(folder / "current/Mango-Studio.apk")
    build("duplicate", False)
    env["MANGO_CERT_SHA256"] = "0" * 64
    build("wrong", False)
    print(
        f"Android {code-1} → {code} accepted, duplicate version and wrong certificate rejected",
        flush=True,
    )


with tempfile.TemporaryDirectory() as tmp:
    if len(sys.argv) > 1:
        windows(Path(tmp), Path(sys.argv[1]).resolve())
    android(Path(tmp))
