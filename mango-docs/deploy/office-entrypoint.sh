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
PY
exec /app/ds/run-document-server.sh
