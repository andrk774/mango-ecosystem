"""Local demonstration client. Reads one device password from the private config."""

import argparse
import json
import ssl
from pathlib import Path
from threading import Event

from paho.mqtt import client as mqtt

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--config", default="mango.json")
parser.add_argument("--id", default="desk")
parser.add_argument("--ca", help="CA certificate file for a private MQTT CA")
args = parser.parse_args()
config = json.loads(Path(args.config).read_text())
host, port = config["Address"].rsplit(":", 1)
device = args.id
root = "mango/" + device + "/"
online = Event()
client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, device)
client.username_pw_set(device, config["Devices"][device])
client.will_set(root + "state", "offline", qos=1, retain=True)
if config["Key"]:
    client.tls_set_context(ssl.create_default_context(cafile=args.ca))


def connected(c, userdata, flags, rc, props):
    if rc.is_failure:
        print("Connection refused", rc)
        return
    c.subscribe(root + "command", 1)
    c.publish(root + "state", "off", 1, retain=True)
    online.set()


demo_sample = 0


def message(c, userdata, msg):
    global demo_sample
    if msg.payload in (b"on", b"off"):
        print("LED", msg.payload.decode(), flush=True)
        c.publish(root + "state", msg.payload, 1, retain=True)
    elif msg.payload == b"ping":
        demo_sample += 1
        data = {"example": "pong", "counter": demo_sample}
        c.publish(root + "telemetry", json.dumps(data), 1)


client.on_connect = connected
client.on_message = message
client.connect(host.strip("[]"), int(port))
client.loop_start()
try:
    if not online.wait(5):
        raise SystemExit("Connection failed")
    print("Demo online. Ctrl+C to stop.", flush=True)
    Event().wait()
except KeyboardInterrupt:
    client.publish(root + "state", "offline", 1, retain=True).wait_for_publish(
        timeout=2
    )
finally:
    client.disconnect()
    client.loop_stop()
