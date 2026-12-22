from pathlib import Path
from shutil import copyfile

root = Path(__file__).resolve().parents[1]
for name in ["Robot", "RC", "KVM"]:
    dest = root / name.lower() / name
    if name != "KVM":
        copyfile(root / "common/Drive.h", dest / "Drive.h")
    if name != "Robot":
        copyfile(root / "common/Camera.h", dest / "Camera.h")
        page = (root / "common/control.html").read_text().replace("__NAME__", name)
        (dest / "Screen.h").write_text(
            '#pragma once\nstatic const char SCREEN[] = R"page(' + page + ')page";\n'
        )
