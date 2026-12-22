import base64, hashlib, json, shutil, subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[1]
out = root / "dist"
doc = (root / "studio/index.html").read_text()


def cat(*paths):
    return "\n".join((root / path).read_text() for path in paths)


for marker, value in [
    ("CSS", cat("studio/style.css", "studio/lab.css")),
    ("COMPILER", cat("dist/vendor.js", "flow/compiler.js", "flow/graph.js")),
    (
        "APP",
        cat(
            "studio/workbench.js",
            "studio/devices.js",
            "studio/extras.js",
            "studio/retro.js",
            "studio/robot3d.js",
            "studio/main.js",
        ),
    ),
    ("WASM", base64.b64encode((root / "retro/orbit.wasm").read_bytes()).decode()),
]:
    # The studio sources share a script scope. Check the combined declarations.
    if marker == "APP":
        subprocess.run(["node", "--check"], input=value, text=True, check=True)
    doc = doc.replace("/*" + marker + "*/", value)
(root / "Mango-Lab.html").write_text(doc)
(out / "index.html").write_text(
    doc.replace(
        "<head>",
        '<head><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#122c39">',
    )
)
manifest = dict(
    name="Mango Lab",
    short_name="Mango",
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
version = hashlib.sha256(doc.encode() + (out / 'fpv.html').read_bytes()).hexdigest()[:16]
(out / "sw.js").write_text(
    "const cache='mango-lab-" + version + "';\n" + cat("studio/sw.js")
)
