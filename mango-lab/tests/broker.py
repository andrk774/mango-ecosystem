import base64
import json
import pathlib
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from paho.mqtt import client as mqtt

exe = str(pathlib.Path(sys.argv[1]).resolve())


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def eventually(ok):
    for _ in range(90):
        try:
            if ok():
                return
        except (OSError, urllib.error.URLError):
            pass
        time.sleep(0.05)
    raise AssertionError("condition timed out")


def api(path="/api", body=None, auth=True):
    headers = {"Origin": url, "X-Mango": "panel"}
    if auth:
        headers["Authorization"] = (
            "Basic "
            + base64.b64encode(("admin:" + cfg["AdminPassword"]).encode()).decode()
        )
    req = urllib.request.Request(url + path, data=body, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=2) as response:
            return response.status, response.read()
    except urllib.error.HTTPError as e:
        return e.code, b""


def state():
    return json.loads(api()[1])[0]


def connect(name, clientid=None, allowed=True):
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, clientid or name)
    c.username_pw_set(name, cfg["Devices"][name])
    if tls:
        c.tls_set(ca_certs=str(root / "cert.pem"))
    result = []
    c.on_connect = lambda c, u, f, rc, p: result.append(not rc.is_failure)
    c.connect("127.0.0.1", tcp)
    c.loop_start()
    eventually(lambda: result)
    assert result[0] == allowed
    clients.append(c)
    return c


def run(restart):
    global clients
    clients = []
    server = subprocess.Popen(
        [exe, "-snapshots", "daily"], cwd=root, stdout=subprocess.DEVNULL, stderr=log
    )
    try:
        eventually(lambda: api(auth=False)[0] == 401)
        assert api("/")[0] == 200
        assert api("/command", b"{}")[0] == 400
        if restart:
            assert state()["State"] == "on", state()
            print("Retained payload after restart OK")
            return
        connect("desk", "lamp", False)
        desk = connect("desk")
        lamp = connect("lamp")
        events = []
        sub = []
        desk.on_message = lambda c, u, m: events.append(m.payload)
        desk.on_subscribe = lambda *a: sub.append(True)
        desk.subscribe("mango/desk/command", 1)
        eventually(lambda: sub)
        desk.publish("mango/desk/state", "on", 1, retain=True).wait_for_publish(2)
        desk.publish("mango/desk/telemetry", '{"temp":21}', 1).wait_for_publish(2)
        eventually(
            lambda: state()["State"] == "on" and state()["Telemetry"] == '{"temp":21}'
        )
        assert api("/command", b'{"ID":"desk","Value":"ping"}')[0] == 202
        eventually(lambda: events == [b"ping"])
        lamp.publish("mango/desk/state", "spoof", 1).wait_for_publish(2)
        time.sleep(0.2)
        assert state()["State"] == "on"
        print(
            "TLS" if tls else "Local TCP",
            "auth, owner topics, telemetry and control OK",
        )
    finally:
        for c in clients:
            c.disconnect()
            c.loop_stop()
        server.terminate()
        server.wait(timeout=5)
        if server.returncode:
            print("Broker exit", server.returncode)


with tempfile.TemporaryDirectory() as tmp:
    root = pathlib.Path(tmp)
    log = open(root / "broker.log", "wb")
    cfgpath = root / "mango.json"
    subprocess.run([exe, "-init"], cwd=root, check=True)
    assert (
        subprocess.run([exe, "-init"], cwd=root, stderr=subprocess.DEVNULL).returncode
        != 0
    )
    cfg = json.loads(cfgpath.read_text())
    tcp = port()
    cfg.update(Address=f"127.0.0.1:{tcp}", Panel=f"127.0.0.1:{port()}")
    url = "http://" + cfg["Panel"]
    for tls in (False, True):
        if tls:
            subprocess.run(
                [
                    "openssl",
                    "req",
                    "-x509",
                    "-newkey",
                    "rsa:2048",
                    "-nodes",
                    "-subj",
                    "/CN=localhost",
                    "-addext",
                    "subjectAltName=IP:127.0.0.1",
                    "-days",
                    "1",
                    "-keyout",
                    "key.pem",
                    "-out",
                    "cert.pem",
                ],
                cwd=root,
                check=True,
                stderr=subprocess.DEVNULL,
            )
            cfg.update(Certificate="cert.pem", Key="key.pem")
        cfgpath.write_text(json.dumps(cfg))
        run(False)
        snap = sorted((root / "daily").iterdir())[-1]
        restore = root / ("secure" if tls else "local")
        cmd = [exe, "-restore", str(restore), "-config", str(snap / "mango.json")]
        subprocess.run(cmd, cwd=root, check=True)
        assert subprocess.run(cmd, cwd=root, stderr=subprocess.DEVNULL).returncode != 0
        assert (restore / "mango.json").read_bytes() == cfgpath.read_bytes()
        (root / "mango.db").rename(root / ("before-" + restore.name + ".db"))
        (restore / "mango.db").rename(root / "mango.db")
        (snap / "mango.json").write_text(cfgpath.read_text() + " ")
        assert (
            subprocess.run(
                [exe, "-restore", "invalid", "-config", str(snap / "mango.json")],
                cwd=root,
                stderr=subprocess.DEVNULL,
            ).returncode
            != 0
        )
        run(True)
        print("Automatic snapshot + restored database + reject damaged copy OK")
