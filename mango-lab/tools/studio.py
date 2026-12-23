import base64, hashlib, json, shutil, subprocess, re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
out = root / "dist"
doc = (root / "studio/index.html").read_text()


def cat(*paths):
    return "\n".join((root / path).read_text() for path in paths)


terms = json.loads(cat("studio/terms.json"))
assert all(
    isinstance(v, str) and v.strip() and not re.search("[а-яА-Я]", v)
    for v in terms.values()
)
strings = set()
for source in [root / "fpv/shell.html", *sorted((root / "fpv/app").glob("*.mjs"))]:
    strings.update(
        x.strip()
        for x in re.findall(
            r'>([^<>`$"{}\n]*[а-яА-Я][^<>`$"{}\n]*)<', source.read_text()
        )
    )
missing = sorted(strings - terms.keys())
(out / "translation-gaps.json").write_text(
    json.dumps(missing, ensure_ascii=False, indent=2)
)
print(
    f"Flight static labels: {len(strings)-len(missing)}/{len(strings)}. Review dist/translation-gaps.json"
)
for marker, value in [
    (
        "CSS",
        cat(
            "studio/style.css",
            "studio/lab.css",
            "studio/engineering.css",
            "studio/experiments.css",
            "studio/vault.css",
        ),
    ),
    (
        "COMPILER",
        cat("dist/vendor.js", "flow/compiler.js", "flow/graph.js", "flow/privacy.js"),
    ),
    (
        "APP",
        cat(
            "studio/workbench.js",
            "studio/engineering.js",
            "studio/engineering07.js",
            "studio/devices.js",
            "studio/extras.js",
            "studio/retro.js",
            "studio/robot3d.js",
            "studio/profile.js",
            "studio/experiments.js",
            "studio/practicum07.js",
            "studio/hub.js",
            "studio/vault.js",
            "studio/catalog.js",
            "studio/access.js",
            "studio/recovery07.js",
            "studio/connect07.js",
            "studio/classroom07.js",
            "studio/studio07.js",
            "studio/main.js",
        ),
    ),
    ("WASM", base64.b64encode((root / "retro/orbit.wasm").read_bytes()).decode()),
]:
    # The studio sources share a script scope. Check the combined declarations.
    if marker == "APP":
        manuals = [
            [p.name, p.read_text()]
            for p in sorted((root / "docs").glob("*.md"))
            if p.name
            not in ("IDEAS-RU.md", "STATUS-060.md", "STATUS-070.md", "IDEAS-070.md")
            and not p.name.endswith(("06.md", "07.md"))
        ]
        value = re.sub(
            r"/\*STUDIO_MANUAL\*/\s*\[\]",
            lambda _: json.dumps(manuals, ensure_ascii=False).replace("<", r"\u003c"),
            value,
        )
        subprocess.run(["node", "--check"], input=value, text=True, check=True)
    doc = doc.replace("/*" + marker + "*/", value)
version = json.loads((root / "package.json").read_text())["version"]
doc = doc.replace("/*VERSION*/", version).replace(
    "/*FPV_SRI*/",
    base64.b64encode(hashlib.sha256((out / "fpv.html").read_bytes()).digest()).decode(),
)
(root / "Mango-Lab.html").write_text(
    doc.replace("/*SHELL*/", "").replace("/*PAYLOAD*/", "")
)


def payload(key, value):
    data = json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace(
        "<", r"\u003c"
    )
    return f'<script type="application/json" id="{key}">{data}</script>'


timer = root / "fpv/timer"
sketches = {
    key: (timer / key / (key + ".ino")).read_text()
    for key in ["MangoGate", "MangoTelemetry"]
}
sketches["MangoTelemetry"] = sketches["MangoTelemetry"].replace(
    '#include "Frame.h"',
    (timer / "MangoTelemetry/Frame.h").read_text().replace("#pragma once", ""),
)
assets = payload("flightSource", (out / "fpv.html").read_text()) + payload(
    "kitSource", sketches
)
extra = cat("studio/hub.css", "studio/studio07.css")
for lang in ("latin", "cyrillic"):
    font = (
        root
        / f"node_modules/@fontsource-variable/manrope/files/manrope-{lang}-wght-normal.woff2"
    )
    extra = extra.replace(f"/*{lang}*/", base64.b64encode(font.read_bytes()).decode())
extra = extra.replace(
    "/*drone*/", base64.b64encode((root / "studio/drone.webp").read_bytes()).decode()
)
doc = (
    doc.replace("/*SHELL*/", "")
    .replace("<body>", "<body class=studio>")
    .replace("</style>", extra + "</style>", 1)
    .replace("/*PAYLOAD*/", assets)
)
(root / "Mango-Studio.html").write_text(doc)
(out / "index.html").write_text(
    doc.replace(
        payload("flightSource", (out / "fpv.html").read_text()),
        payload("flightSource", None),
    ).replace(
        "<head>",
        '<head><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#102937">',
        1,
    )
)
manifest = dict(
    name="Mango Studio",
    short_name="Studio",
    start_url="/",
    display="standalone",
    background_color="#f4f6f5",
    theme_color="#122c39",
    icons=[],
)
for size in (192, 512):
    name = f"icon-{size}.png"
    shutil.copy2(root / "studio" / name, out / name)
    manifest["icons"].append(
        dict(src="/" + name, sizes=f"{size}x{size}", type="image/png")
    )
(out / "manifest.webmanifest").write_text(json.dumps(manifest))
hash_bytes = lambda b: hashlib.sha256(b).hexdigest()
files = ["/", "/fpv.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"]
integrity = {}
for path in files:
    blob = (out / (path[1:] or "index.html")).read_bytes()
    integrity[path] = [hash_bytes(blob)]
    if path == "/":
        integrity[path].append(
            hash_bytes(
                blob.replace(
                    b"<body class=studio>", b"<body class=studio data-arena>", 1
                )
            )
        )
# Separate exact aggregate bytes from overlapping source categories.
breakdown = {
    "standalone": len(doc.encode()),
    "web": (out / "index.html").stat().st_size,
    "fpv-embedded": len(
        payload("flightSource", (out / "fpv.html").read_text()).encode()
    ),
    "fonts-base64": sum(
        len(s) for s in re.findall(r"woff2;base64,([a-zA-Z0-9+/=]+)", doc)
    ),
    "textures-base64": sum(
        len(s) for s in re.findall(r"image/[a-zA-Z]+;base64,([a-zA-Z0-9+/=]+)", doc)
    ),
    "manual-utf8": len(json.dumps(manuals, ensure_ascii=False).encode()),
}
if (out / "fpv-modules.json").exists():
    modules = json.loads((out / "fpv-modules.json").read_text())
    breakdown.update({k: v for k, v in modules.items() if k.startswith("fpv/app/")})
report = out / "sizes.json"
previous = json.loads(report.read_text())["bytes"] if report.exists() else {}
report.write_text(
    json.dumps(
        {
            "bytes": breakdown,
            "delta": (
                {k: v - previous.get(k, 0) for k, v in breakdown.items()}
                if previous
                else {}
            ),
        },
        indent=2,
    )
)
print("Studio bytes", breakdown["standalone"], "web", breakdown["web"])
worker = "const integrity=" + json.dumps(integrity) + ";\n" + cat("studio/sw.js")
version = hash_bytes(worker.encode())[:16]
(out / "sw.js").write_text("const cache='mango-lab-" + version + "';\n" + worker)
