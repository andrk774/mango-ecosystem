import hashlib
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from backup_cycle import cycle_checks, CHECK, DAY_WINDOW


class CycleTests(unittest.TestCase):
    now = 1800000000
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.bundle = self.root/'bundle'
        self.bundle.write_bytes(b'demo')
        self.gen = '4'*64
        self.backup = {'timestamp':self.now-40, 'ok':True}
        self.manifest = dict(snapshot=self.gen, encryptedOnly=True,
                             snapshot_timestamp=self.now-40, files=[dict(path='test', bytes=40)])
        self.receipt = dict(snapshot=self.gen, ok=True, snapshot_timestamp=self.now-40,
                            at=self.now-10, verification=CHECK, files=1, bytes=40)
        self.data = dict(clusters=4, samples=5, verified=True, at=self.now-20, cutoff=self.now-30,
                         sha256=hashlib.sha256(b'demo').hexdigest(), bytes=4)
        (self.root/'live').mkdir()
        for k in ('audit','drill'):
            (self.root/'live'/(k+'.ok')).write_text(str(self.now-20))
        for name in ('identity','journal','socialnet','messenger','cloudbox'):
            path=self.root/'live'/('lints-'+name+'.count')
            path.write_text('' if name=='journal' else 'unused_index|2\n')
            os.utime(path,(self.now-27,self.now-27))
        self.save()

    def test_audit_requires_all_databases_and_checks_threshold(self):
        path=self.root/'live/lints-identity.count'
        path.write_text('no_primary_key|2\n')
        os.utime(path,(self.now-25,self.now-25))
        self.assertFalse(self.checks()['pg-night-audit']['ok'])
        self.assertTrue(cycle_checks(self.root,self.root,self.bundle,self.now,2)['pg-night-audit']['ok'])
        os.utime(path,(self.now-4000,self.now-4000))
        self.assertFalse(cycle_checks(self.root,self.root,self.bundle,self.now,2)['pg-night-audit']['ok'])
        path.unlink()
        self.assertFalse(self.checks()['pg-night-audit']['ok'])

    def test_audit_names_every_bad_report_without_exposing_input(self):
        live = self.root/'live'
        (live/'lints-journal.count').unlink()
        stale = live/'lints-socialnet.count'
        os.utime(stale, (self.now-4000, self.now-4000))
        bad = live/'lints-cloudbox.count'
        bad.write_text('no_primary_key|3\nprivate-input|1\n')
        os.utime(bad, (self.now-22, self.now-22))
        check = self.checks()['pg-night-audit']
        self.assertFalse(check['ok'])
        for text in ('2/5', 'Журнал имён', 'SocialNet', 'CloudBox'):
            self.assertIn(text, check['detail'])
        for text in ('Mango ID', 'Messenger', 'private-input', 'Без первичного ключа'):
            self.assertNotIn(text, check['detail'])

    def test_missing_audit_stamp_leaves_all_unconfirmed(self):
        (self.root/'live/audit.ok').unlink()
        check = self.checks()['pg-night-audit']
        self.assertFalse(check['ok'])
        for label in ('Mango ID', 'Журнал имён', 'SocialNet', 'Mango Messenger', 'CloudBox'):
            self.assertIn(label, check['detail'])

    def test_audit_total_threshold_and_distribution(self):
        for name, value in [('identity', 1), ('messenger', 3)]:
            path = self.root/'live'/('lints-'+name+'.count')
            path.write_text(f'unused_index|5\nno_primary_key|{value}\n')
            os.utime(path, (self.now-25, self.now-25))
        for limit, expected in [(3, False), (4, True)]:
            check = cycle_checks(self.root, self.root, self.bundle, self.now, limit)['pg-night-audit']
            self.assertEqual(check['ok'], expected)
            self.assertEqual('Превышен порог' in check['detail'], not expected)
            for text in ('Без первичного ключа 4', 'Mango ID — 1', 'Журнал имён — 0',
                         'SocialNet — 0', 'Mango Messenger — 3', 'CloudBox — 0'):
                self.assertIn(text, check['detail'])

    def save(self):
        for name,d in [('backup-result.json',self.backup),('pc-copy-result.json',self.receipt),
                       ('offsite/'+self.gen+'/manifest.json',self.manifest),('quality/portable.json',self.data)]:
            path=self.root/name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(d))

    def checks(self):
        return cycle_checks(self.root,self.root,self.bundle,self.now)

    def test_ok(self):
        result=self.checks()
        self.assertTrue(all(x['ok'] for x in result.values()))
        self.assertNotIn(self.gen,json.dumps(result))
        self.assertIn('UTC',result['pc-backup']['detail'])

    def test_old_generation_with_matching_file_counts(self):
        self.backup['timestamp']+=20
        self.save()
        self.assertFalse(self.checks()['pc-backup']['ok'])

    def test_incomplete_manifest(self):
        for k,v in [('files',[]),('files',[dict(path='test',bytes=38)]),
                    ('snapshot','8'*64),('encryptedOnly',False),('snapshot_timestamp',self.now-100)]:
            old=self.manifest[k]
            self.manifest[k]=v
            self.save()
            self.assertFalse(self.checks()['pc-backup']['ok'],k)
            self.manifest[k]=old

    def test_bad_receipt(self):
        for k,v in [('snapshot','../wrong'),('files',True),('at',self.now+1),('at',self.now-100),
                    ('verified',None),('verification','other'),('ok',False)]:
            if k=='verified':
                (self.root/'pc-copy-result.json').write_text('[]')
            else:
                (self.root/'pc-copy-result.json').write_text(json.dumps({**self.receipt,k:v}))
            self.assertFalse(self.checks()['pc-backup']['ok'])

    def test_independent_signals(self):
        (self.root/'live/drill.ok').write_text(str(self.now-DAY_WINDOW))
        (self.root/'pc-copy-result.json').unlink()
        r=self.checks()
        self.assertTrue(r['pg-night-audit']['ok'] and r['pg-portable']['ok'])
        self.assertFalse(r['pg-wal-g-drill']['ok'] or r['pc-backup']['ok'])

    def test_stale_or_corrupt(self):
        self.bundle.write_bytes(b'xxxx')
        self.assertFalse(self.checks()['pg-portable']['ok'])
        self.bundle.write_bytes(b'demo')
        for field,value in [('at',self.now-DAY_WINDOW),('samples',0),('clusters',3),('cutoff',self.now+1)]:
            (self.root/'quality/portable.json').write_text(json.dumps({**self.data,field:value}))
            self.assertFalse(self.checks()['pg-portable']['ok'])

    def test_symlink(self):
        self.bundle.rename(self.root/'other')
        self.bundle.symlink_to(self.root/'other')
        self.assertFalse(self.checks()['pg-portable']['ok'])
