import ssl
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import host_health as h


class HostHealthTests(unittest.TestCase):
    def test_tls_expiry(self):
        now=1800000000
        dates=iter([21,20,40,60,120])
        rows=h.tls_rows(now,lambda _:now+next(dates)*h.DAY)
        self.assertEqual([r['ok'] for r in rows.values()],[False,False,True,True,True])

    def test_tls_trust_error_does_not_hide_others(self):
        def probe(host):
            if host==h.DOMAINS[0]:
                raise ssl.SSLError('internal text')
            return 1900000000
        rows=h.tls_rows(1800000000,probe)
        self.assertEqual(sum(v['ok'] for v in rows.values()),4)
        self.assertNotIn('internal text',str(rows))

    def test_trend_horizon(self):
        self.assertFalse(h.trend(lambda:2.7)[0])
        self.assertFalse(h.trend(lambda:0.1)[0])
        self.assertTrue(h.trend(lambda:-4)[0])
        self.assertTrue(h.trend(lambda:8)[0])
        with self.assertRaises(ValueError):
            h.trend(lambda:float('nan'))

    def test_stale_metrics(self):
        with patch('host_health.run',return_value='{"data":{"result":[]}}'):
            with self.assertRaises(ValueError):
                h.trend()

    def test_units(self):
        self.assertAlmostEqual(h.offset('Offset: -187us\n'),-0.000187)
        self.assertAlmostEqual(h.offset('   Offset: +125.78ms'),0.12578)
        with self.assertRaises(ValueError):
            h.offset('Offset: unknown')

    def test_time_offset(self):
        with patch('host_health.run', side_effect=['yes','Offset: -1.2s','no']):
            self.assertFalse(h.clock()[0])
            self.assertFalse(h.clock()[0])

    def test_descriptors_use_soft_limit(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            folder=root/'2'
            (folder/'fd').mkdir(parents=True)
            (folder/'limits').write_text('Max open files   4     20     files')
            (folder/'fd/1').touch()
            self.assertEqual(h.fd_fraction(2,root),(.25,1,4))

    def test_missing_sources_never_report_ok(self):
        with patch('host_health.tls_rows',return_value={}),patch('host_health.run',side_effect=subprocess.TimeoutExpired('probe',4)):
            rows=h.capacity()
            self.assertEqual(len(rows),3)
            self.assertFalse(any(row['ok'] for row in rows.values()))
