"""Local demonstration client. Reads one device password from the private config."""

import argparse
import json
import re
import ssl
import time
from pathlib import Path
from threading import Event

from paho.mqtt import client as mqtt


class DeviceCommands:
    """Remember accepted IDs through reconnects. Never evict a live ID."""

    def __init__(self):
        self.cache = {}
        self.state = "off"
        self.counter = 0

    def receive(self, payload, now, send):
        if payload == b"ping":  # legacy read-only probe
            send("telemetry", '{"example":"pong"}')
            return
        match = re.fullmatch(rb"v1 ([a-f0-9]{24}) ([0-9]{10}) (on|off|ping)", payload)
        if not match:
            print("Invalid or unversioned command", flush=True)
            return
        key, expiry, op = (field.decode("ascii") for field in match.groups())
        expiry = int(expiry)
        self.cache = {k: v for k, v in self.cache.items() if v[0] > now}
        if now < 1704067200 or expiry > now + 30:
            result = "clock"
        elif now >= expiry:
            result = "expired"
        elif key in self.cache:
            result = op if self.cache[key] == (expiry, op) else "conflict"
        elif len(self.cache) >= 32:
            result = "busy"
        else:
            self.cache[key] = expiry, op
            result = op
            if op == "ping":
                self.counter += 1
                send(
                    "telemetry",
                    json.dumps({"example": "pong", "counter": self.counter}),
                )
            else:
                self.state = op
                send("state", op)
        print("Command", key, result, flush=True)
        send("ack", key + " " + result)


if __name__ == "__main__":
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
        c.publish(root + "state", commands.state, 1, retain=True)
        online.set()

    commands = DeviceCommands()

    def message(c, userdata, msg):
        def send(topic, value):
            c.publish(root + topic, value, 1, retain=topic == "state")

        commands.receive(msg.payload, int(time.time()), send)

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
