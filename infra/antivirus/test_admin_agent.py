import copy
import datetime as dt
import json
from pathlib import Path
import tempfile
import unittest
import uuid
from admin_agent import Agent, configuration, render, stamp, validate, valid_config

BASE = Path(__file__).parent.joinpath('clamd.conf').read_text(encoding='utf-8')
FRESH = 'DatabaseMirror database.clamav.net\nScriptedUpdates yes\n'
CONFIG = configuration(BASE, FRESH)


class AgentTests(unittest.TestCase):
    def job(self, **values):
        return dict(id=str(uuid.uuid4()), actor='test-owner', reason='Planned maintenance',
                    requested_at=stamp(), action='configure', revision=0, config=copy.deepcopy(CONFIG), **values)

    def test_limits_and_fixed_mirrors(self):
        self.assertTrue(valid_config(CONFIG))
        for name, value in [('max_file_mb', -1), ('max_recursion', 100), ('scan_timeout_ms', True), ('scan_timeout_ms', 180001), ('mirror', 'custom')]:
            c = dict(CONFIG);c[name] = value
            self.assertFalse(valid_config(c))
        changed = dict(CONFIG, mirror='microsoft', max_recursion=10)
        clamd, fresh = render(BASE, changed)
        self.assertEqual(configuration(clamd, fresh), changed)
        self.assertIn('AlertExceedsMax yes', clamd)
        self.assertNotIn('DatabaseMirror', fresh)

    def test_request_identity_age_and_unknown_fields(self):
        job = self.job();validate(job, job['id'])
        for change in [{'id': str(uuid.uuid4())}, {'action': 'command'}, {'path': '/tmp'},
                       {'requested_at': (dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=1)).isoformat()},
                       {'requested_at': (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=1)).isoformat()}]:
            with self.assertRaises((ValueError, TypeError)):
                validate(dict(job, **change), job['id'])

    def test_queue_replay_conflict_and_bounded_commands(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder);release = root / 'release';spool = root / 'spool'
            release.mkdir();spool.mkdir()
            for sub in ['requests', 'results', '.private']:
                (spool / sub).mkdir()
            (release / 'clamd.conf').write_text(BASE);(release / 'freshclam.conf').write_text(FRESH)
            calls = []
            def run(*args, **kwargs):
                calls.append(args)
                if args[0] == 'inspect':
                    return json.dumps([{'Mounts': [{'Destination': '/etc/clamav/'+n, 'Source': str(release/n), 'RW': False} for n in ['clamd.conf', 'freshclam.conf']], 'Config': {'Labels': {'com.docker.compose.project': 'qa', 'com.docker.compose.project.config_files': str(release/'compose.yml')}}}])
                return 'ClamAV test' if args[-1] == '--version' else 'OK'
            agent = Agent(spool, release, gid=None, runner=run)
            agent.once()
            job = self.job();job.update(action='reload')
            request = spool/'requests'/(job['id']+'.json')
            request.write_text(json.dumps(job));agent.once()
            self.assertEqual(json.loads((spool/'results'/request.name).read_text(encoding='utf-8'))['result'], 'accepted')
            self.assertEqual(calls.count(('exec', 'mango-antivirus', 'clamdscan', '--reload')), 1)
            request.write_text(json.dumps(job));agent.once()
            self.assertEqual(calls.count(('exec', 'mango-antivirus', 'clamdscan', '--reload')), 1)
            state_path = spool/'.private'/'state.json';state = json.loads(state_path.read_text(encoding='utf-8'))
            state['last_action'] = 0;state_path.write_text(json.dumps(state))
            job = self.job();job['revision'] = 100
            request = spool/'requests'/(job['id']+'.json');request.write_text(json.dumps(job));agent.once()
            self.assertEqual(json.loads((spool/'results'/request.name).read_text(encoding='utf-8'))['result'], 'failed')
            self.assertIn('уже изменились', json.loads((spool/'results'/request.name).read_text(encoding='utf-8'))['message'])
            self.assertFalse(any(c[0] == 'compose' for c in calls))
            self.assertTrue(json.loads((spool/'status.json').read_text(encoding='utf-8'))['healthy'])

    def test_configuration_failure_restores_both_files(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder);release = root/'release';spool = root/'spool'
            release.mkdir();(spool/'.private').mkdir(parents=True)
            (release/'clamd.conf').write_text(BASE);(release/'freshclam.conf').write_text(FRESH)
            agent = Agent(spool, release, gid=None)
            _, _, _, state = agent.load();calls = []
            def restart():
                calls.append(1)
                if len(calls) == 1:
                    raise RuntimeError('synthetic startup failure')
            agent.restart = restart
            with self.assertRaises(RuntimeError):
                agent.configure(dict(CONFIG, max_recursion=10), state, BASE, FRESH)
            self.assertEqual((release/'clamd.conf').read_text(encoding='utf-8'), BASE)
            self.assertEqual((release/'freshclam.conf').read_text(encoding='utf-8'), FRESH)
            self.assertFalse(agent.journal.exists())
            self.assertEqual(len(calls), 2)


class MonitorTests(unittest.TestCase):
    def test_freshness_independent_of_ping(self):
        from admin_agent import signature_health
        loaded = 'ClamAV 1.5.5/28225/Tue Dec 29 06:25:39 2026'
        header = 'ClamAV-VDB:29 Dec 2026 06-25 +0000:28225:355842:90:X:X:svc.clamav-publisher:1798525539'
        now = 1798525541
        self.assertEqual(signature_health(loaded, header, now)['state'], 'current')
        self.assertEqual(signature_health(loaded, header, now + 48*3600)['state'], 'stale')
        self.assertEqual(signature_health(loaded, header, now - 60)['state'], 'unknown')
        self.assertEqual(signature_health(loaded, 'invalid', now)['state'], 'unknown')
        self.assertEqual(signature_health('ClamAV test', header, now)['state'], 'unknown')
        mismatch = signature_health(loaded, header+'\n'+header.replace('28225','28226'), now)
        self.assertEqual(mismatch['state'], 'mismatch')
        self.assertFalse(mismatch['matched'])

    def test_status_exposes_no_configuration_and_flags_drift(self):
        from admin_agent import client_status, monitor
        row = {'Name':'/mango-ecosystem-portal-1', 'Config':{'Env':['OTHER=test-secret', 'MANGO_ANTIVIRUS_MODE=required']},
               'NetworkSettings':{'Networks':{'mango-antivirus-private':{}}}, 'State':{'Running':True}}
        result = client_status([row])
        self.assertNotIn('test-secret', json.dumps(result))
        self.assertEqual(result['portal'], 'required')
        self.assertEqual(result['socialnet-api'], 'unknown')
        row['Config']['Env'].append('MANGO_ANTIVIRUS_HOST=other')
        self.assertEqual(client_status([row])['portal'], 'check')
        row['NetworkSettings']['Networks'] = {}
        self.assertEqual(client_status([row])['portal'], 'network')
        row['State']['Running'] = False
        self.assertEqual(client_status([row])['portal'], 'offline')
        def unavailable(*args, **kwargs):
            raise RuntimeError()
        self.assertEqual(monitor(unavailable, 'n/a'), {'signatures':{'state':'unknown'},'clients':{}})


if __name__ == '__main__':
    unittest.main()
