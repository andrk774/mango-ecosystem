"""Read-only component inventory; does not test or reproduce a vulnerability."""
import argparse
import json
import pathlib
import re
import subprocess
from datetime import datetime, timezone

parser = argparse.ArgumentParser()
parser.add_argument('--repo', action='append', default=[], help='label=local_git_repository')
parser.add_argument('--runtime', type=pathlib.Path, required=True, help='runtime_inventory.py JSON')
args = parser.parse_args()
pattern = re.compile(r'lovable|supabase|postgrest', re.I)
extensions = {'.go', '.kt', '.kts', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.yaml', '.yml', '.toml', '.tf', '.mod', '.sum', '.rs', '.lock'}
exclude = {'docs', 'vendor', 'node_modules', 'build', 'dist', '.git', 'artifacts', 'test-results'}
repos = []
for value in args.repo:
    label, raw_path = value.split('=', 1)
    root = pathlib.Path(raw_path).resolve(strict=True)
    names = subprocess.check_output(['git', '-C', str(root), 'ls-files', '-z', '--cached', '--others', '--exclude-standard']).decode().split('\0')
    inspected = 0
    matches = []
    for name in sorted(set(names)):
        rel = pathlib.PurePosixPath(name)
        if not name or set(rel.parts) & exclude or (rel.suffix not in extensions and rel.name != 'Dockerfile'):
            continue
        path = root / name
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 5_000_000:
            continue
        inspected += 1
        for number, line in enumerate(path.read_text(encoding='utf-8-sig', errors='replace').splitlines(), 1):
            terms = sorted({m.group(0).lower() for m in pattern.finditer(line)})
            if terms:
                matches.append({'path': name, 'line': number, 'terms': terms})
    repos.append({'label': label, 'files_inspected': inspected, 'matches': matches})

runtime = json.loads(args.runtime.read_text(encoding='utf-8-sig'))
hits = []
for item in runtime['containers']:
    public_metadata = [item['name'], item['image'], *item['environment_keys']]
    terms = sorted({m.group(0).lower() for text in public_metadata for m in pattern.finditer(text)})
    if terms:
        hits.append({'container': item['name'], 'terms': terms})
print(json.dumps({
    'observed_at': datetime.now(timezone.utc).isoformat(),
    'method': 'static component inventory; no exploitation or URL probing',
    'repositories': repos,
    'runtime_observed_at': runtime['observed_at'],
    'running_containers': len(runtime['containers']),
    'runtime_metadata_matches': hits,
    'limitations': 'Names/dependency/config references only; not proof of authorization or RLS correctness. External hosted accounts and unmanaged hosts are not covered.',
}, ensure_ascii=False, indent=2))
