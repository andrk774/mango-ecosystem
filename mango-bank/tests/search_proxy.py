"""Local reverse proxy for search and CSV. Access logs include the complete request line."""

from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from threading import Thread
import urllib.request


def verify(web, url):
    log = []

    class Proxy(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            log.append(fmt % args)

        def do_POST(self):
            if self.path != "/api/find":
                self.send_error(404)
                return
            body = self.rfile.read(int(self.headers["content-length"]))
            request = urllib.request.Request(
                url + self.path,
                body,
                headers={"X-Mango": "1", "Content-Type": "application/json"},
            )
            with web.open(request, timeout=5) as upstream:
                self.send_response(upstream.status)
                self.end_headers()
                self.wfile.write(upstream.read())

    local = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with HTTPServer(("127.0.0.1", 0), Proxy) as proxy:
        thread = Thread(target=proxy.serve_forever, daemon=True)
        thread.start()
        try:
            for term in ("Куропаткин", "TR-8671328"):
                for download in (True, False):
                    payload = json.dumps(dict(q=term, download=download)).encode()
                    with local.open(
                        "http://127.0.0.1:" + str(proxy.server_port) + "/api/find",
                        payload,
                        timeout=8,
                    ) as resp:
                        assert resp.status == 200 and resp.read()
        finally:
            proxy.shutdown()
            thread.join()
    assert len(log) == 4 and all("POST /api/find HTTP/" in entry for entry in log)
    print("PASS proxy · query and download use clean URLs")
