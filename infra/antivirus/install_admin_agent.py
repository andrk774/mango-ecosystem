#!/usr/bin/env python3
"""Install fixed-purpose operator after configuring read-only ClamAV mounts."""
import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument('--release', required=True)
parser.add_argument('--portal-uid', type=int, default=1000)
parser.add_argument('--portal-gid', type=int, default=1000)
args = parser.parse_args()
release = Path(args.release).resolve(strict=True)
if os.geteuid() != 0 or not re.fullmatch(r'/opt/mango(?:-releases|/releases)/[A-Za-z0-9_-]+', str(release)):
    raise SystemExit('Expected root and an explicit Mango release directory')
if args.portal_uid < 1000 or args.portal_gid < 1000:
    raise SystemExit('Portal must use an unprivileged uid/gid')
for name in ['compose.yml', 'clamd.conf', 'freshclam.conf']:
    file = release/name
    if not file.is_file() or file.is_symlink() or file.stat().st_uid != 0 or file.stat().st_mode & 0o022:
        raise SystemExit('Expected existing root-owned read-only scanner configuration')
spool = Path('/var/lib/mango-antivirus-admin')
for name, uid, gid, mode in [('', 0, args.portal_gid, 0o750), ('requests', args.portal_uid, args.portal_gid, 0o700),
                              ('results', 0, args.portal_gid, 0o750), ('.private', 0, 0, 0o700)]:
    target = spool/name
    if target.is_symlink():
        raise SystemExit('Unexpected symlink')
    target.mkdir(exist_ok=True);os.chown(target, uid, gid);target.chmod(mode)
destination = Path('/opt/mango-antivirus-admin')
if destination.is_symlink() or (destination.exists() and
        (not destination.is_dir() or destination.stat().st_uid != 0 or destination.stat().st_mode & 0o022)):
    raise SystemExit('Unsafe operator installation directory')
destination.mkdir(mode=0o755, exist_ok=True)
if (destination/'admin_agent.py').is_symlink():
    raise SystemExit('Unexpected operator symlink')
shutil.copyfile(Path(__file__).with_name('admin_agent.py'), destination/'admin_agent.py')
os.chown(destination/'admin_agent.py', 0, 0);(destination/'admin_agent.py').chmod(0o755)
unit = f'''[Unit]
Description=Mango ClamAV bounded administration queue
After=docker.service
Requires=docker.service
[Service]
Type=oneshot
User=root
UMask=0027
ExecStart=/usr/bin/python3 /opt/mango-antivirus-admin/admin_agent.py --release {release} --portal-gid {args.portal_gid}
TimeoutStartSec=8min
MemoryMax=256M
CPUQuota=20%
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectHome=true
ProtectSystem=strict
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictAddressFamilies=AF_UNIX
ReadWritePaths={spool} {release}
'''
Path('/etc/systemd/system/mango-antivirus-admin.service').write_text(unit)
Path('/etc/systemd/system/mango-antivirus-admin.timer').write_text('''[Unit]
Description=Refresh Mango ClamAV administration state
[Timer]
OnBootSec=20s
OnUnitInactiveSec=20s
AccuracySec=1s
[Install]
WantedBy=timers.target
''')
Path('/etc/logrotate.d/mango-antivirus-admin').write_text('''/var/lib/mango-antivirus-admin/.private/audit.jsonl {
  size 10M
  rotate 8
  compress
  missingok
  notifempty
  create 0600 root root
}
''')
subprocess.run(['systemctl', 'daemon-reload'], check=True)
subprocess.run(['systemctl', 'enable', '--now', 'mango-antivirus-admin.timer'], check=True)
subprocess.run(['systemctl', 'start', 'mango-antivirus-admin.service'], check=True)
print('ClamAV operator installed; portal mounts and owner login are checked separately.')
