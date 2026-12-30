"""Promptfoo adapter. Only a case number and a strict verdict cross the process boundary."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'src'))
from mango_ai_quality.cli import grade, load_profile
from mango_ai_quality.provider import Provider


def evaluate(profile, index, engine):
    if not 0 <= index < min(10, len(profile['cases'])):
        raise ValueError('case')
    case = profile['cases'][index]
    if engine == 'fixture:correct':
        answer = json.dumps(case['expected'])
    elif engine == 'fixture:wrong':
        answer = '[]'
    else:
        provider, model = engine.split(':', 1)
        client = Provider(provider, model)
        try:
            answer = client.complete([{'role':'system','content':profile['system']},
                                      {'role':'user','content':case['input']}])
        finally:
            client.close()
    return 'pass' if grade(case, answer) else 'fail'


if __name__ == '__main__':
    try:
        source = load_profile(sys.argv[1])
        if len(sys.argv) == 2:
            print(len(source['cases']))
        else:
            print(evaluate(source, int(sys.argv[2]), sys.argv[3]))
    except Exception:
        print('adapter error', file=sys.stderr)
        sys.exit(2)
