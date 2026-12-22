"""Optional one-way telemetry connectors. No commands, wildcard subscriptions or token logging."""

import argparse
import json
import math
import os
import re
import ssl
import time
from pathlib import Path
from urllib import request, parse
from paho.mqtt import client as mqtt


def required(key):
    value = os.environ.get(key)
    if not value:
        raise ValueError("Missing " + key)
    return value


def metric(data, key):
    if isinstance(data, str):
        try:
            data = json.loads(data)
        except ValueError:
            return None
    if not isinstance(data, dict):
        return None
    n = data.get(key)
    return n if type(n) in (int, float) and abs(n) < 1e14 and math.isfinite(n) else None


def packets(kind, name, key, val, online):
    if kind == "iot":
        root = "dev/" + name + "/"
        meta = {
            "name": "Mango Lab",
            "fw": "0.2",
            "props": {key: {"type": "number", "settable": False}},
        }
        return [
            (root + "$meta", json.dumps(meta)),
            (root + key, str(val) if val is not None else ""),
            (root + "$state", "ready" if online else "lost"),
        ]
    root = "mangolab/" + name + "/" + key
    config = {
        "unique_id": "mangolab_" + name + "_" + key,
        "name": "Mango " + name + " " + key,
        "state_topic": root,
        "availability_topic": root + "/status",
    }
    return [
        (
            "homeassistant/sensor/mangolab_" + name + "_" + key + "/config",
            json.dumps(config),
        ),
        (root, str(val) if val is not None else ""),
        (root + "/status", "online" if online else "offline"),
    ]


def client(name, password, user, ca=None):
    c = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, name)
    c.username_pw_set(user, password)
    if ca is not False:
        c.tls_set_context(ssl.create_default_context(cafile=ca))
    return c


def remote(name, user):
    return client(name, required("REMOTE_PASSWORD"), user, os.getenv("REMOTE_CA"))


def router(cfg, device):
    # A separate, read-only account on the existing router telemetry broker.
    address, port = cfg["Address"].rsplit(":", 1)
    local = client(
        device,
        cfg["Devices"][device],
        device,
        os.getenv("LAB_CA") if cfg["Key"] else False,
    )
    root = "mango/" + device + "/"
    local.will_set(root + "state", "offline", 1, True)
    source = remote("mango-router-reader", required("REMOTE_USER"))

    def ready(c, ud, flags, rc, props):
        if not rc.is_failure:
            c.subscribe("esp32_nat_router/state", 1)

    def receive(c, ud, msg):
        if len(msg.payload) > 8192:
            return
        try:
            state = json.loads(msg.payload)
        except ValueError:
            return
        safe = {k: metric(state, k) for k in ["free_heap", "uptime", "rssi"]}
        if any(v is None for v in safe.values()):
            return
        local.publish(root + "telemetry", json.dumps(safe), 1)
        local.publish(root + "state", "sample", 1, True)

    source.on_connect, source.on_message = ready, receive
    local.connect(address.strip("[]"), int(port))
    local.loop_start()
    try:
        source.connect(required("REMOTE_HOST"), int(os.getenv("REMOTE_PORT", "8883")))
        source.loop_forever()
    finally:
        source.disconnect()
        local.publish(root + "state", "offline", 1, True).wait_for_publish(timeout=2)
        local.disconnect()
        local.loop_stop()


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def panel(cfg):
    url = "http://" + cfg["Panel"]
    if url.split(":")[1] != "//127.0.0.1":
        raise ValueError("Use 127.0.0.1 for the bridge")
    passwords = request.HTTPPasswordMgrWithDefaultRealm()
    passwords.add_password(None, url, "admin", cfg["AdminPassword"])
    op = request.build_opener(
        request.ProxyHandler({}), NoRedirect(), request.HTTPBasicAuthHandler(passwords)
    )
    with op.open(url + "/api", timeout=4) as r:
        return json.load(r)


def bridge(cfg, args):
    if args.mode == "router":
        router(cfg, args.device)
        return
    external = args.mode != "telegram"
    if external:
        name = required("REMOTE_DEVICE") if args.mode == "iot" else args.device
        if args.mode == "iot" and not re.fullmatch("d[0-9a-f]{16}", name):
            raise ValueError("REMOTE_DEVICE")
        c = remote(
            name if args.mode == "iot" else "mangolab-" + name,
            name if args.mode == "iot" else required("REMOTE_USER"),
        )
        availability, lost = packets(args.mode, name, args.key, None, False)[-1]
        c.will_set(availability, lost, 1, True)
        c.connect(required("REMOTE_HOST"), int(os.getenv("REMOTE_PORT", "8883")))
        c.loop_start()
    else:
        token = required("BOT_TOKEN")
        chat = required("STAFF_CHAT_ID")
        if not re.fullmatch(r"-?\d+", chat) or not re.fullmatch(
            r"\d+:[A-Za-z0-9_-]+", token
        ):
            raise ValueError("Bot settings")
    previous = None
    try:
        while True:
            row = next(r for r in panel(cfg) if r["ID"] == args.device)
            online = row["Online"]
            value = metric(row["Telemetry"], args.key) if online else None
            if external and (online, value) != previous:
                for topic, payload in packets(args.mode, name, args.key, value, online):
                    if not payload:
                        continue
                    info = c.publish(topic, payload, 1, True)
                    info.wait_for_publish(timeout=6)
                    if not info.is_published():
                        raise RuntimeError("MQTT delivery")
                previous = (online, value)
            elif not external and previous != online:
                if previous is not None:
                    body = parse.urlencode(
                        {
                            "chat_id": chat,
                            "text": "Mango Lab · "
                            + args.device
                            + (" в сети" if online else " отключено"),
                        }
                    ).encode()
                    with request.build_opener(NoRedirect()).open(
                        "https://api.telegram.org/bot" + token + "/sendMessage",
                        body,
                        timeout=8,
                    ) as resp:
                        if not json.load(resp)["ok"]:
                            raise RuntimeError("Telegram")
                previous = online
            time.sleep(10)
    finally:
        if external:
            c.publish(availability, lost, 1, True).wait_for_publish(timeout=2)
            c.disconnect()
            c.loop_stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["iot", "ha", "router", "telegram"])
    parser.add_argument("device")
    parser.add_argument("--key", default="counter")
    parser.add_argument("--config", default="mango.json")
    args = parser.parse_args()
    cfg = json.loads(Path(args.config).read_text())
    if args.device not in cfg["Devices"] or not re.fullmatch(
        "[a-z][a-z0-9_]{0,30}", args.key
    ):
        parser.error("Device or metric")
    try:
        bridge(cfg, args)
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        raise SystemExit("Bridge stopped · " + type(exc).__name__) from None
