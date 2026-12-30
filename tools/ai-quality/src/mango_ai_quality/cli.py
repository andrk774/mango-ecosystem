import argparse
import hashlib
import importlib.metadata
import json
import math
import os
from pathlib import Path
import sys
import time

from .provider import Provider


def encoding(name):
    import tiktoken
    return tiktoken.get_encoding(name)


def chunks(text, limit, enc):
    if limit < 8: raise ValueError('Chunk size must be at least 8 tokens')
    result=[];ids=enc.encode(text,disallowed_special=());offset=0
    while offset<len(ids):
        end=min(offset+limit,len(ids))
        while end>offset:
            try:
                part=enc.decode_bytes(ids[offset:end]).decode('utf-8')
                if len(enc.encode(part,disallowed_special=())) <= limit: break
            except UnicodeDecodeError: pass
            end-=1
        if end==offset: raise ValueError('Cannot preserve Unicode within the token budget')
        result.append(part);offset=end
    return result


def _unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('Duplicate JSON key')
    return result


def _finite_number(text):
    number = float(text)
    if not math.isfinite(number):
        raise ValueError('Invalid JSON number')
    return number


def _parse_json(text):
    return json.loads(text, object_pairs_hook=_unique_object,
                      parse_constant=_finite_number, parse_float=_finite_number)


def _matches(actual, expected):
    # Python bool is a subclass of int. In JSON these are different types.
    if isinstance(actual, bool) or isinstance(expected, bool):
        return actual is expected
    if isinstance(actual, dict):
        return (isinstance(expected, dict) and actual.keys() == expected.keys()
                and all(_matches(value, expected[key]) for key, value in actual.items()))
    if isinstance(actual, list):
        return (isinstance(expected, list) and len(actual) == len(expected)
                and all(_matches(a, b) for a, b in zip(actual, expected)))
    return actual == expected


def grade(case, answer):
    try:
        obj = _parse_json(answer)
        return isinstance(obj, dict) and _matches(obj, case['expected'])
    except (ValueError, TypeError, RecursionError):
        return False


def load_profile(path):
    profile = _parse_json(Path(path).read_text(encoding='utf-8-sig'))
    if not isinstance(profile, dict) or not all(
        isinstance(profile.get(k), str) and profile[k].strip() for k in ('project', 'system')
    ):
        raise ValueError('Profile must specify project and system instructions')
    cases = profile.get('cases')
    if not isinstance(cases, list) or not 1 <= len(cases) <= 50:
        raise ValueError('Profile must contain 1–50 synthetic cases')
    ids = set()
    for case in cases:
        if (not isinstance(case, dict) or not isinstance(case.get('id'), str) or not case['id'].strip()
                or not isinstance(case.get('expected'), dict) or not isinstance(case.get('input'), str)
                or len(case['input']) > 16000):
            raise ValueError('Invalid case')
        if case['id'] in ids:
            raise ValueError('Duplicate case ID')
        ids.add(case['id'])
    return profile


def main(argv=None):
    parser=argparse.ArgumentParser(description='Mango: synthetic AI quality checks and local token counting')
    parser.add_argument('--profile')
    sub=parser.add_subparsers(dest='command',required=True)
    sub.add_parser('doctor')
    sub.add_parser('validate')
    tokens=sub.add_parser('tokens')
    tokens.add_argument('file');tokens.add_argument('--encoding',default='o200k_base')
    tokens.add_argument('--chunk-size',type=int,default=800);tokens.add_argument('--chunks-out')
    run=sub.add_parser('run')
    run.add_argument('--provider',choices=['openai','anthropic'],required=True)
    run.add_argument('--model',required=True);run.add_argument('--limit',type=int,default=3)
    run.add_argument('--report')
    args=parser.parse_args(argv)
    try:
        if args.command=='doctor':
            print(json.dumps({'packages':{p:importlib.metadata.version(p) for p in ['openai','anthropic','tiktoken','httpx']},
                'openai_key_configured':bool(os.environ.get('OPENAI_API_KEY')),
                'anthropic_key_configured':bool(os.environ.get('ANTHROPIC_API_KEY'))},indent=2))
            return 0
        if args.command=='tokens':
            file=Path(args.file)
            if file.stat().st_size>2*1024*1024: raise ValueError('Text file exceeds 2 MiB')
            text=file.read_text(encoding='utf-8-sig');enc=encoding(args.encoding)
            parts=chunks(text,args.chunk_size,enc)
            if args.chunks_out:
                # Exclusive create prevents accidentally overwriting the source or a report.
                with Path(args.chunks_out).open('x',encoding='utf-8') as target:
                    for i,part in enumerate(parts): target.write(json.dumps({'index':i,'text':part},ensure_ascii=False)+'\n')
            print(json.dumps({'encoding':args.encoding,'text_tokens':len(enc.encode(text,disallowed_special=())),
                'chunks':len(parts),'largest_chunk_tokens':max([len(enc.encode(p,disallowed_special=())) for p in parts],default=0),
                'note':'Text tokens only; chat framing, tools and images are excluded.'}))
            return 0
        if not args.profile: raise ValueError('--profile is required')
        profile=load_profile(args.profile)
        if args.command=='validate':
            print(json.dumps({'project':profile['project'],'valid_cases':len(profile['cases']),'network_calls':0}))
            return 0
        if not 1<=args.limit<=10: raise ValueError('Limit must be 1–10; each case makes one paid request')
        rows=[];client=Provider(args.provider,args.model)
        try:
            for case in profile['cases'][:args.limit]:
                start=time.monotonic()
                try:
                    answer=client.complete([{'role':'system','content':profile['system']},{'role':'user','content':case['input']}])
                    rows.append({'id':case['id'],'passed':grade(case,answer),
                                 'answer_sha256':hashlib.sha256(answer.encode()).hexdigest()})
                except Exception as error:
                    # Provider errors may contain credentials, input text or response bodies.
                    rows.append({'id':case['id'],'passed':False,'error_type':type(error).__name__})
                rows[-1]['seconds']=round(time.monotonic()-start,3)
        finally: client.close()
        result={'project':profile['project'],'scope':'synthetic provider evaluation, not application end-to-end',
                'provider':args.provider,'model':args.model,'passed':all(r['passed'] for r in rows),'cases':rows}
        serialized=json.dumps(result,ensure_ascii=False,indent=2)
        if args.report:
            with Path(args.report).open('x',encoding='utf-8') as output: output.write(serialized+'\n')
        print(serialized)
        return 0 if result['passed'] else 1
    except Exception as error:
        # Configuration errors are written by us, never include SDK/server error bodies.
        print('AI check failed: '+(str(error) if isinstance(error,ValueError) else type(error).__name__),file=sys.stderr)
        return 2


if __name__=='__main__': sys.exit(main())
