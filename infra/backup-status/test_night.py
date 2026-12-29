import datetime as dt
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
import night_window as w


class NightTest(unittest.TestCase):
    def setUp(self):
        self.name = 'mango-pg-portable'
        self.due = int(dt.datetime(2026,12,28,22,50,tzinfo=w.UTC).timestamp())
        self.now = self.due + 12*3600
        self.timer = dict(ActiveState='active', LastTriggerUSec='Mon 2026-12-28 22:50:01 UTC',
                          NextElapseUSecRealtime='Tue 2026-12-29 22:50:00 UTC')
        self.rows = [self.event(1),self.event(9,'done')]

    def event(self, seconds, outcome=None, uid='night'):
        return dict(UNIT=self.name+'.service',INVOCATION_ID=uid,JOB_RESULT=outcome,
                    __REALTIME_TIMESTAMP=str((self.due+seconds)*1000000))

    def result(self):
        return w.detail(self.name,self.timer,self.rows,self.now)

    def test_utc_rollover(self):
        self.assertTrue(self.result()['ok'])
        self.assertIn('28.12.2026 22:50 UTC',self.result()['detail'])

    def test_manual_success_does_not_hide_failure(self):
        self.rows[1]['JOB_RESULT']='failed'
        self.rows.extend([self.event(3600,None,'manual'),self.event(3601,'done','manual')])
        self.assertFalse(self.result()['ok'])
        self.assertIn('Ошибка службы',self.result()['detail'])

    def test_missed_timer_is_not_an_exit_failure(self):
        self.timer['LastTriggerUSec']='Sun 2026-12-27 22:50:01 UTC'
        self.assertIn('Нет срабатывания',self.result()['detail'])
        self.assertFalse(self.result()['ok'])

    def test_no_join_between_invocations(self):
        self.rows[1]['INVOCATION_ID']='manual'
        self.assertFalse(self.result()['ok'])

    def test_ambiguous_start(self):
        self.rows.append(self.event(12,None,'extra'))
        self.assertFalse(self.result()['ok'])

    def test_pending(self):
        self.rows.pop()
        self.now=self.due+15
        self.assertIn('Ждём завершения',self.result()['detail'])
        self.now+=7200
        self.assertFalse(self.result()['ok'])

    def test_timer_disabled(self):
        self.timer['ActiveState']='inactive'
        self.assertFalse(self.result()['ok'])

    def test_missing_journal(self):
        def timeout(_):
            raise subprocess.TimeoutExpired('command',4)
        self.assertFalse(any(row['ok'] for row in w.night_checks(self.now,timeout).values()))

    def test_times_cannot_override_an_unhealthy_cluster(self):
        with tempfile.TemporaryDirectory() as td:
            root=Path(td)
            data={'timestamp':self.now,'clusters':{'identity':{'full':self.due,'restored':self.due+60}}}
            (root/'pgbackrest-result.json').write_text(json.dumps(data))
            checks={'pgmetrics-identity':{'ok':True,'stats':{'stamp':self.now-8}},
                    'pgbackrest-identity':{'ok':False},
                    'pgbackrest-cloudbox':{'ok':True},
                    'pgmetrics-cloudbox':{'ok':True,'stats':{'stamp':self.now-300}}}
            w.add_times(checks,root,self.now)
            self.assertTrue(checks['pgmetrics-identity']['ok'])
            self.assertIn('UTC',checks['pgmetrics-identity']['detail'])
            self.assertFalse(checks['pgbackrest-identity']['ok'])
            self.assertFalse(checks['pgbackrest-cloudbox']['ok'])
            self.assertFalse(checks['pgmetrics-cloudbox']['ok'])
