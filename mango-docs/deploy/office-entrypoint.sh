#!/bin/bash
set -euo pipefail
export JWT_SECRET="$(cat /run/secrets/office_jwt)"
test "${#JWT_SECRET}" -ge 32
# The vendor entrypoint updates JWT/database settings but preserves this field.
python3 - <<'PY'
import json
from pathlib import Path
p = Path('/etc/onlyoffice/documentserver/local.json')
data = json.loads(p.read_text()) if p.exists() else {}
data.setdefault('services', {}).setdefault('CoAuthoring', {})['request-filtering-agent'] = {
    'allowPrivateIPAddress': False,
    'allowMetaIPAddress': False,
    'allowIPAddressList': ['172.31.50.3'],
}
p.write_text(json.dumps(data, indent=2))
# Slow connections must not restart the editor while its assets are still loading.
# Keep a bounded startup deadline; the default 30 s can cause a reload loop.
for kind in ('documenteditor', 'spreadsheeteditor', 'presentationeditor'):
    page = Path('/var/www/onlyoffice/documentserver/web-apps/apps') / kind / 'main/index.html'
    text = page.read_text()
    old = "        }, 30000);\n\n        var require = {\n            waitSeconds: 30,"
    new = "        }, 180000);\n\n        var require = {\n            waitSeconds: 180,"
    if old not in text and new not in text:
        raise RuntimeError('Unsupported editor loader: ' + kind)
    page.write_text(text.replace(old, new))
PY
exec /app/ds/run-document-server.sh
