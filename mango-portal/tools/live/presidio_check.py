"""Check the production rule set against Microsoft's local Presidio recognizers."""
from pathlib import Path
import json
import subprocess
from presidio_analyzer import Pattern, PatternRecognizer

rules = json.loads(subprocess.check_output([
    "node", "--input-type=module", "-e",
    "import {patterns} from './src/pii.js';console.log(JSON.stringify(patterns))"
], cwd=Path(__file__).resolve().parents[2]))
recognizers = [PatternRecognizer(supported_entity=label, supported_language="ru",
    patterns=[Pattern(name=label,regex=expression,score=0.8)]) for label,expression in rules]

def mask(text):
    for entry in recognizers:
        for hit in sorted(entry.analyze(text,entry.supported_entities),key=lambda result:-result.start):
            text=text[:hit.start]+'['+hit.entity_type+']'+text[hit.end:]
    return text

if __name__ == '__main__':
    assert mask('Почта test@example.org и +7 (000) 555-00-00')=='Почта [EMAIL] и [PHONE]'
    assert mask('СНИЛС 000-000-000 00')=='СНИЛС [SNILS]'
    print('Presidio local checks passed')
