import os, subprocess, sys
from pathlib import Path
from urllib.parse import urlsplit
proxy=urlsplit(os.environ.get('HTTPS_PROXY') or os.environ.get('https_proxy') or '')
options=[]
trust_store=Path("/etc/ssl/certs/java/cacerts")
if trust_store.is_file():
    options.append(f"-Djavax.net.ssl.trustStore={trust_store}")
if proxy.hostname:
    for scheme in ('http','https'):
        options.extend([f'-D{scheme}.proxyHost={proxy.hostname}', f'-D{scheme}.proxyPort={proxy.port or 80}'])
    options.append('-Dhttp.nonProxyHosts=localhost|127.*|[::1]')
raise SystemExit(subprocess.call(['bash','gradlew',*options,*sys.argv[1:]]))
