import hashlib
import io
import tarfile
import unittest
from unittest.mock import patch
from verify_bundle import compare, verify, TARGET


def archive(*items):
    stream=io.BytesIO()
    with tarfile.open(fileobj=stream,mode='w:gz') as tar:
        for name,value in items:
            entry=tarfile.TarInfo(name)
            if value is None:
                entry.type=tarfile.SYMTYPE
                entry.linkname='unrelated'
                tar.addfile(entry)
            else:
                entry.size=len(value)
                tar.addfile(entry,io.BytesIO(value))
    stream.seek(0)
    return stream


class BundleTests(unittest.TestCase):
    body=b'synthetic portable archive'
    expected=dict(verified=True,clusters=4,bytes=len(body),sha256=hashlib.sha256(body).hexdigest())

    def test_only_exact_member(self):
        compare(archive(('another',b'data'),('./'+TARGET,self.body)),self.expected)
        with self.assertRaises(ValueError):
            compare(archive(('other/'+TARGET,self.body)),self.expected)

    def test_mismatch(self):
        for item in [b'wrong', b'X'+self.body[1:],None]:
            with self.assertRaises(ValueError):
                compare(archive((TARGET,item)),self.expected)

    def test_duplicate(self):
        with self.assertRaises(ValueError):
            compare(archive((TARGET,self.body),(TARGET,self.body)),self.expected)

    def test_explicit_snapshot_only(self):
        with self.assertRaises(ValueError):
            verify(['restic'],'latest','/capture',self.expected)

    def test_producer_error(self):
        with patch('verify_bundle.subprocess.Popen') as popen:
            proc=popen.return_value.__enter__.return_value
            proc.stdout=archive((TARGET,self.body))
            proc.wait.return_value=1
            with self.assertRaises(RuntimeError):
                verify(['restic'],'1'*64,'/capture',self.expected)
            self.assertEqual(popen.call_args.args[0],['restic','--no-lock','--no-cache','dump','1'*64,'/capture/infrastructure.tgz'])
