"""Render the two isolated restore paths of the operator's backup.py.

The production runner includes host-specific configuration. Read that runner
on the host and emit a new candidate only. Never connect to a live database.
"""
import argparse
import ast
import os
from pathlib import Path
import textwrap

# pg_dump includes policy definitions but not roles, even with --no-acl.
# Use a constant here. Never execute role definitions from an archive.
ROLE_SQL = (
    "CREATE ROLE cloudbox_runtime NOLOGIN NOINHERIT NOSUPERUSER "
    "NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS"
)


def render(source):
    """Fail closed on unrecognized runners and on ambiguous restore sites."""
    tree = ast.parse(source)
    sites = []
    for fn in tree.body:
        if not isinstance(fn, ast.FunctionDef) or fn.name not in ('validate_pending', 'restore'):
            continue
        if not any(isinstance(n, ast.List) and {'--network', 'none', 'postgres:17-alpine'}
                   <= {a.value for a in n.elts if isinstance(a, ast.Constant)}
                   for n in ast.walk(fn)):
            raise ValueError('Expected an isolated PostgreSQL 17 drill')
        targets = [n for n in ast.walk(fn) if isinstance(n, ast.Constant)
                   and n.value == 'pg_restore']
        if len(targets) != 1:
            raise ValueError('Expected a single restore in ' + fn.name)
        site = targets[0]
        loop = next(n for n in ast.walk(fn) if isinstance(n, ast.For)
                    and n.lineno < site.lineno <= n.end_lineno)
        stmt = next(n for n in loop.body if n.lineno <= site.lineno <= n.end_lineno)
        origin = ast.get_source_segment(source, stmt)
        if '--exit-on-error' not in origin or '--no-acl' not in origin:
            raise ValueError('Unexpected pg_restore options')
        var = 'db' if fn.name == 'validate_pending' else 'service'
        names = {n.id for n in ast.walk(loop.target) if isinstance(n, ast.Name)}
        if var not in names:
            raise ValueError('Missing database identifier')
        sites.append((stmt.lineno - 1, stmt.col_offset, var))
    if sorted(s[2] for s in sites) != ['db', 'service']:
        raise ValueError('Both backup and scheduled restore must be updated together')
    if ROLE_SQL in source:
        raise ValueError('Restore role already installed')
    lines = source.splitlines(keepends=True)
    for line, column, var in sorted(sites, reverse=True):
        block = f"""if {var} == 'cloudbox-db':
    # Cluster roles are absent from pg_dump. Retain the policy and fail on errors.
    subprocess.run(['docker', 'exec', container, 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1',
                    '-U', 'postgres', '-d', 'postgres', '-c', {ROLE_SQL!r}],
                   check=True, timeout=20, stdout=subprocess.DEVNULL)
"""
        lines.insert(line, textwrap.indent(block, ' ' * column))
    result = ''.join(lines)
    compile(result, 'backup.py', 'exec')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('candidate', type=Path)
    args = parser.parse_args()
    content = render(args.source.read_text())
    with args.candidate.open('x', opener=lambda p, flags: os.open(p, flags, 0o600)) as out:
        out.write(content)
