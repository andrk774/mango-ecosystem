import sqlite3
import unittest
from mail_relay import incoming, outbound, DOMAIN


class MailRelay(unittest.TestCase):
    def test_delivery_uses_envelope(self):
        data = b"To: Other <other@example.org>\r\nSubject: Notes\r\n\r\nHello"
        to = "one@" + DOMAIN
        item = incoming(data, "sender@example.org", to)
        self.assertEqual(item["to"], to)
        self.assertEqual(item["body"], "Hello")
        self.assertNotEqual(item["stamp"], incoming(data, "sender@example.org", "two@" + DOMAIN)["stamp"])
        with self.assertRaises(ValueError):
            incoming(b"Content-Type: text/html\r\n\r\n<b>HTML</b>", "test@example.org", to)

    def test_no_second_send_after_lost_receipt(self):
        db = sqlite3.connect(":memory:")
        self.addCleanup(db.close)
        sent, receipts = [], []

        def request(data):
            if data["action"] == "next":
                return dict(sender="one@" + DOMAIN, recipient="one@example.org", stamp="abc", id=1, token="stub")
            receipts.append(data["action"])
            if len(receipts) == 1:
                raise TimeoutError()

        def transport(job, key):
            sent.append(key)

        with self.assertRaises(TimeoutError):
            outbound(db, request, transport)
        outbound(db, request, transport)
        self.assertEqual(len(sent), 1)
        self.assertEqual(receipts, ["delivered", "delivered"])
