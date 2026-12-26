"""Re-test the original Footlight decisions with only the example-review prompts changed."""
import argparse
import json
import os
from pathlib import Path
import tempfile

from copperline_ai import Trial
from footlight import load, grade, shift, OUT, Replay, save
from intelligence import digest, prompt, validate, example_review


class Matched(Replay):
    def __init__(self, mode):
        super().__init__()
        self.extra=Trial('nvidia',mode,OUT/'additional-calls.json')
        self.extra.gateway.limit=6
        self.original=0
        self.changed=0
        for row in json.loads((OUT/'clauses-calls.json').read_text()):
            if 'answer' in row:
                self.answers[row['request']]=row['answer']

    def predict(self,role,ctx):
        if not example_review(role,ctx):
            self.original+=1
            return super().predict(role,ctx)
        self.changed+=1
        key=digest(['nvidia',prompt(role,ctx)])
        if key in self.answers:
            return validate(role,ctx,self.answers[key]),key,True
        return self.extra.predict(role,ctx)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['record','replay','resume'])
    args=parser.parse_args()
    os.environ['VERIFLOW_ENGINE']='langgraph'
    model=Matched(args.mode)
    world=load('shift')
    runs=[]
    for case in world['cases']:
        with tempfile.TemporaryDirectory() as tmp:
            runs.append(shift(Path(tmp),world,case,model,version=5))
    cases=[grade(*args) for args in zip(runs,world['cases'],load('expected'),strict=True)]
    if model.extra.index!=len(model.extra.rows):
        raise ValueError('Unused predictions')
    for i,c in enumerate(cases,1):
        print(i,c['failures'] or 'PASS', c['trace']['accounts']['venue-a'].get('example_review'))
    report=dict(engine='langgraph',qualification_version=5,original_lookups=model.original,
                example_lookups=model.changed,passed=sum(not c['failures'] for c in cases),cases=cases)
    path=OUT/'matched-results.json'
    if model.extra.recording:
        if path.exists():raise FileExistsError(path)
        save(path,report)
    else:
        def outcomes(data):
            return [(r['checks'],r['trace']['receipts'],r['trace']['proof'],
                     r['trace']['accounts']['venue-a'].get('example_review')) for r in data['cases']]
        if outcomes(report)!=outcomes(json.loads(path.read_text())):raise ValueError('Replay divergence')
        print('Matched checks, decisions, receipts and proofs')
    print(report['passed'],'of',len(cases))
    raise SystemExit(report['passed']!=len(cases))
