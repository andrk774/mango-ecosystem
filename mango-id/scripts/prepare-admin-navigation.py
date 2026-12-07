"""Remove the redundant realm heading from Mango's inherited admin bundle.

The vendor bundle is pinned: a Keycloak upgrade must be reviewed before this
transform is used again. All modules keep their relative paths in a new asset
namespace, so cached chunks cannot mix old and new copies of the entry module.
"""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

EXPECTED_MAIN = "964ba02b77038e07cfaf6effd20d28256057382b15fad6150fd3d666007164b8"
PREFIX = "theme/keycloak.v2/admin/"
MAIN = "assets/main-BXTsfcNv.js"
HEADING = 'be("h2",{className:"pf-v5-c-nav__section-title",style:{wordWrap:"break-word"},children:[b("span",{"data-testid":"currentRealm",children:T9(e,l.displayName,s)})," ",b(t0,{color:"blue",children:e("currentRealm")})]})'


def prepare(jar: Path, output: Path) -> dict:
    with ZipFile(jar) as source:
        original = source.read(PREFIX + "resources/" + MAIN)
        if hashlib.sha256(original).hexdigest() != EXPECTED_MAIN:
            raise ValueError("Unreviewed Keycloak admin bundle; refusing to patch")
        code = original.decode("utf-8")
        if code.count(HEADING) != 1:
            raise ValueError("Expected exactly one realm heading")
        patched = code.replace(HEADING, "null").encode("utf-8")
        digest = hashlib.sha256(patched).hexdigest()
        namespace = "mango-nav-" + digest[:12]
        template = source.read(PREFIX + "index.ftl").decode("utf-8")
        for expression in ("${entryScript}", "${import}"):
            old = "${resourceUrl}/" + expression
            if template.count(old) != 1:
                raise ValueError("Unexpected admin template asset reference")
            template = template.replace(old, "${resourceUrl}/" + namespace + "/" + expression)
        # Validate everything before writing. Only the Mango theme is overridden.
        for item in source.infolist():
            if item.is_dir() or not item.filename.startswith(PREFIX + "resources/"):
                continue
            relative = item.filename[len(PREFIX + "resources/"):]
            if ".." in Path(relative).parts or Path(relative).is_absolute():
                raise ValueError("Unsafe archive member")
            target = output / "resources" / namespace / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(patched if relative == MAIN else source.read(item))
        output.mkdir(parents=True, exist_ok=True)
        (output / "index.ftl").write_text(template, encoding="utf-8")
        report = {"keycloak": "26.8.2", "original_sha256": EXPECTED_MAIN,
                  "patched_sha256": digest, "namespace": namespace,
                  "removed_heading_count": 1}
        (output / "navigation-build.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
        return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--jar", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(prepare(args.jar, args.output)))
