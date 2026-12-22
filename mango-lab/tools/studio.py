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
    ("COMPILER", cat("dist/vendor.js", "flow/compiler.js", "flow/graph.js")),
    (
        "APP",
        cat(
            "studio/workbench.js",
            "studio/engineering.js",
            "studio/devices.js",
            "studio/extras.js",
            "studio/retro.js",
            "studio/robot3d.js",
            "studio/profile.js",
            "studio/experiments.js",
            "studio/hub.js",
            "studio/vault.js",
            "studio/catalog.js",
            "studio/access.js",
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
            if p.name not in ("IDEAS-RU.md", "STATUS-060.md")
            and not p.name.endswith("06.md")
        ]
        value = re.sub(
            r"/\*STUDIO_MANUAL\*/\s*\[\]",
            lambda _: json.dumps(manuals, ensure_ascii=False).replace("<", r"\u003c"),
            value,
        )
        value = re.sub(
            r"/\*TERMS\*/\s*\{\}",
            lambda _: json.dumps(terms, ensure_ascii=False),
            value,
        )
        subprocess.run(["node", "--check"], input=value, text=True, check=True)
    doc = doc.replace("/*" + marker + "*/", value)
version = json.loads((root / "package.json").read_text())["version"]
doc = doc.replace("/*VERSION*/", version)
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
extra = cat("studio/hub.css")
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
worker = "const integrity=" + json.dumps(integrity) + ";\n" + cat("studio/sw.js")
version = hash_bytes(worker.encode())[:16]
(out / "sw.js").write_text("const cache='mango-lab-" + version + "';\n" + worker)
