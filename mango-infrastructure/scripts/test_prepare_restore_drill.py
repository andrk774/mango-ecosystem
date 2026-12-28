import unittest
from unittest.mock import Mock

from prepare_restore_drill import ROLE_SQL, render

RUNNER = """
def validate_pending():
    subprocess.run(['docker','run','--network','none','postgres:17-alpine'])
    for db in DBS:
        subprocess.run(['pg_restore','--no-acl','--exit-on-error'],check=True)
def restore():
    subprocess.run(['docker','run','--network','none','postgres:17-alpine'])
    for i, (service, _) in enumerate(zip(DBS, DBS)):
        with nullcontext():
            subprocess.run(['pg_restore','--no-acl','--exit-on-error'],check=True)
"""


class DrillTest(unittest.TestCase):
    def test_role_for_cloudbox_only_in_both_paths(self):
        import contextlib
        for path in ['validate_pending', 'restore']:
            for databases in [['identity-db'], ['socialnet-db', 'cloudbox-db', 'identity-journal']]:
                proc = Mock()
                ns = dict(DBS=databases, subprocess=proc, container='test-drill',
                          nullcontext=contextlib.nullcontext)
                exec(render(RUNNER), ns)
                ns[path]()
                calls = proc.run.call_args_list[1:]
                for db in databases:
                    if db == 'cloudbox-db':
                        role = calls.pop(0)
                        self.assertEqual(role.args[0][:4], ['docker', 'exec', 'test-drill', 'psql'])
                        self.assertIn('ON_ERROR_STOP=1', role.args[0])
                        self.assertEqual(role.args[0][-1], ROLE_SQL)
                        self.assertTrue(role.kwargs['check'])
                        self.assertTrue({'NOLOGIN', 'NOSUPERUSER', 'NOBYPASSRLS',
                                         'NOCREATEDB', 'NOCREATEROLE', 'NOREPLICATION',
                                         'NOINHERIT'} <= set(ROLE_SQL.split()))
                    self.assertEqual(calls.pop(0).args[0], ['pg_restore', '--no-acl', '--exit-on-error'])
                self.assertFalse(calls)

    def test_reject_drift_and_duplicate_application(self):
        for src in [render(RUNNER), RUNNER.replace('none', 'bridge'),
                    RUNNER.replace('restore():', 'other():'),
                    RUNNER.replace('--exit-on-error', '--verbose')]:
            with self.assertRaises(ValueError):
                render(src)
