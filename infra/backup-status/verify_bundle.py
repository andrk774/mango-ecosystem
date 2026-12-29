"""Stream a single encrypted member. The archive is never extracted to disk."""
import hashlib
import re
import subprocess
import tarfile
from pathlib import PurePosixPath

TARGET = 'mango/infrastructure/pg-insights-copy/statistics.restic.tar'


def compare(stream, expected):
    if (expected.get('verified') is not True or expected.get('clusters') != 4
            or type(expected.get('bytes')) is not int or not 0 < expected['bytes'] <= 128*1024*1024
            or not re.fullmatch('[a-f0-9]{64}',expected['sha256'])):
        raise ValueError('invalid reference')
    seen = False
    with tarfile.open(fileobj=stream,mode='r|gz',bufsize=128*1024) as archive:
        for entry in archive:
            if str(PurePosixPath(entry.name)) != TARGET:
                continue
            if seen or not entry.isfile() or entry.size != expected['bytes']:
                raise ValueError('unexpected archive member')
            source = archive.extractfile(entry)
            with source:
                digest = hashlib.sha256()
                while chunk := source.read(131072):
                    digest.update(chunk)
            if digest.hexdigest() != expected['sha256']:
                raise ValueError('different portable generation')
            seen = True
    if not seen:
        raise ValueError('missing archive member')


def verify(restic, snapshot, stage, expected):
    if not re.fullmatch('[a-f0-9]{64}',snapshot) or not PurePosixPath(stage).is_absolute():
        raise ValueError('snapshot and capture root required')
    # The operator supplies the existing trusted command prefix. Never accept user input.
    cmd = [*restic, '--no-lock','--no-cache','dump',snapshot,str(PurePosixPath(stage)/'infrastructure.tgz')]
    with subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL) as proc:
        try:
            compare(proc.stdout,expected)
            while proc.stdout.read(131072):
                pass
            if proc.wait(timeout=30):
                raise RuntimeError('incomplete restic stream')
        finally:
            if proc.poll() is None:
                proc.kill()
