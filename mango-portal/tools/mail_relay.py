"""Optional Mango Mail relay. Run on a trusted mail host, not inside the web app."""
import hashlib
import http.client
import json
import os
import smtplib
import sqlite3
import ssl
import sys
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import formatdate
from pathlib import Path

DOMAIN = "mail.mangoecosystem.ru"


def digest(data):
    return hashlib.sha256(data).hexdigest()


def secret(name):
    value = Path(os.environ[name]).read_text().strip()
    if not value:
        raise ValueError("empty configuration")
    return value


def call(data):
    token = secret("MANGO_MAIL_RELAY_TOKEN_FILE")
    conn = http.client.HTTPSConnection("mangoecosystem.ru", timeout=15)
    try:
        conn.request("POST", "/work/relay", json.dumps(data, ensure_ascii=False).encode(),
                     {"Content-Type": "application/json", "Authorization": "Bearer " + token})
        response = conn.getresponse()
        if response.status in (404, 413, 422):
            raise ValueError("unknown recipient or unsupported message")
        if response.status != 200:
            raise RuntimeError("relay unavailable")
        return json.loads(response.read(150000))
    finally:
        conn.close()


def incoming(raw, sender, recipient):
    # Both addresses are supplied by the MTA envelope, not by MIME headers.
    if not raw or len(raw) > 262144 or not recipient.lower().endswith("@" + DOMAIN):
        raise ValueError("recipient or size")
    msg = BytesParser(policy=policy.default).parsebytes(raw)
    if any(p.is_attachment() or p.get_filename() for p in msg.walk()):
        raise ValueError("attachments not supported")
    part = msg.get_body(preferencelist=("plain",))
    if not part:
        raise ValueError("plain text required")
    return dict(action="incoming", to=recipient, **{"from": sender},
                stamp=digest(recipient.lower().encode() + b"\0" + raw),
                subject=str(msg.get("Subject") or "Без темы"), body=part.get_content())


def submit(job, key):
    msg = EmailMessage(policy=policy.SMTP)
    msg["From"] = job["sender"]
    msg["To"] = job["recipient"]
    msg["Message-ID"] = "<" + key + "@" + DOMAIN + ">"
    msg["Date"] = formatdate(localtime=False, usegmt=True)
    msg["Subject"] = job["subject"]
    msg.set_content(job["body"], cte="quoted-printable")
    with smtplib.SMTP_SSL(os.environ["MANGO_SMTP_HOST"], 465, timeout=20,
                          context=ssl.create_default_context()) as server:
        server.login(os.environ["MANGO_SMTP_USER"], secret("MANGO_SMTP_PASSWORD_FILE"))
        server.send_message(msg, from_addr=job["sender"], to_addrs=[job["recipient"]])


def outbound(db, request=call, transport=submit):
    db.execute("CREATE TABLE IF NOT EXISTS receipts(k TEXT PRIMARY KEY, result TEXT NOT NULL)")
    job = request({"action": "next"})
    if not job:
        return
    if not job["sender"].endswith("@" + DOMAIN) or job["recipient"].endswith("@" + DOMAIN):
        raise ValueError("unexpected envelope")
    key = digest((job["sender"] + "\0" + job["stamp"]).encode())
    # If a process stops during SMTP submission, do not send again blindly.
    with db:
        first = db.execute("INSERT OR IGNORE INTO receipts VALUES (?, 'pending')", (key,)).rowcount
    if first:
        try:
            transport(job, key)
            result = "delivered"
        except (smtplib.SMTPRecipientsRefused, smtplib.SMTPDataError, smtplib.SMTPSenderRefused):
            result = "failed"
        except (smtplib.SMTPAuthenticationError, smtplib.SMTPConnectError):
            with db:
                db.execute("DELETE FROM receipts WHERE k=?", (key,))
            raise
        with db:
            db.execute("UPDATE receipts SET result=? WHERE k=?", (result, key))
    else:
        result = db.execute("SELECT result FROM receipts WHERE k=?", (key,)).fetchone()[0]
    if result == "pending":
        print("Check the SMTP log for Message-ID <" + key + "@" + DOMAIN + ">", file=sys.stderr)
        return 75
    request({"action": result, "id": job["id"], "token": job["token"]})


def main(argv):
    os.umask(0o077)
    if argv == ["next"]:
        db = sqlite3.connect(os.environ["MANGO_MAIL_RECEIPTS"])
        try:
            return outbound(db)
        finally:
            db.close()
    if len(argv) == 3 and argv[0] == "incoming":
        call(incoming(sys.stdin.buffer.read(262145), argv[1], argv[2]))
        return 0
    return 64


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (ValueError, LookupError) as error:
        sys.exit(65 if sys.argv[1:2] == ["incoming"] and not isinstance(error, KeyError) else 75)
    except Exception:
        print("Mail relay unavailable, check configuration or delivery logs.", file=sys.stderr)
        sys.exit(75)
