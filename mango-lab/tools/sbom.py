"""Deterministic CycloneDX inventory for Studio archives, including cross-build targets."""

from pathlib import Path
import re, json
from urllib.parse import quote

root = Path(__file__).resolve().parents[1]
lock = json.loads((root / "package-lock.json").read_text())
components = {}


def add(kind, name, version, license_id=None, dev=False):
    ref = "pkg:" + kind + "/" + quote(name, safe="/") + "@" + version
    c = dict(
        type="library",
        name=name,
        version=version,
        purl=ref,
        scope="optional" if dev else "required",
    )
    if license_id:
        c["licenses"] = (
            [{"license": {"id": license_id}}]
            if re.fullmatch(r"[A-Za-z0-9.+-]+", license_id)
            else [{"expression": license_id}]
        )
    components[ref] = c


for path, item in lock["packages"].items():
    if path:
        add(
            "npm",
            path.split("node_modules/")[-1],
            item["version"],
            item.get("license"),
            item.get("dev", False) or item.get("optional", False),
        )
for path in ("mqtt/go.mod", "fpv/native/windows/go.mod"):
    for name, version in re.findall(
        r"^\s*(?:require\s+)?([\w./-]+)\s+(v[\w.\-]+)", (root / path).read_text(), re.M
    ):
        lic = {
            "github.com/gorilla/websocket": "BSD-2-Clause",
            "golang.org/x/sys": "BSD-3-Clause",
            "github.com/mochi-mqtt/server/v2": "MIT",
            "github.com/rs/xid": "MIT",
            "go.etcd.io/bbolt": "MIT",
        }.get(name)
        add("golang", name, version, lic)
for name, v, lic in [
    ("Go", "1.27.4", "BSD-3-Clause"),
    ("Arduino-ESP32", "3.0.7", "LGPL-2.1-or-later"),
    ("ESP-IDF", "5.5.3", "Apache-2.0"),
    ("PubSubClient", "2.8", "MIT"),
    ("Adafruit-BusIO", "1.17.4", "MIT"),
    ("Adafruit-GFX", "2.0.1", "BSD-2-Clause"),
    ("Adafruit-SSD1306", "2.5.13", "BSD-3-Clause"),
]:
    add("generic", name, v, lic)
sbom = {
    "bomFormat": "CycloneDX",
    "specVersion": "1.5",
    "version": 1,
    "metadata": {
        "component": {
            "type": "application",
            "name": "Mango Studio",
            "version": lock["version"],
        }
    },
    "components": [components[k] for k in sorted(components)],
}
(root / "docs/SBOM.cdx.json").write_text(
    json.dumps(sbom, indent=2, ensure_ascii=False) + "\n"
)
print("SBOM components", len(components))
