"""Run the current evidence validator on archived raw replies in original attempt order."""
import json
import os
from pathlib import Path
import tempfile

from criteria_check import examples
from footlight import MissingReplay, Replay, OUT, grade, load, shift, save
from intelligence import Hold, digest, example_review, prompt, validate


class EvidenceReplay(Replay):
    def __init__(self):
        super().__init__()
        self.raw={}
        for name in ('clauses','additional'):
            for row in json.loads((OUT/f'{name}-calls.json').read_text()):
                for attempt in row['attempts']:
                    key=digest(['nvidia',attempt['messages']])
                    if key!=row['request'] or attempt['agent']!='research':
                        raise ValueError('Unexpected archived request')
                    self.raw.setdefault(key,[]).append(attempt)
        self.records=[]

    def predict(self,role,ctx):
        if not example_review(role,ctx):
            return super().predict(role,ctx)
        key=digest(['nvidia',prompt(role,ctx)])
        if key not in self.raw:
            raise MissingReplay('No matching research replay')
        attempts=self.raw[key]
        for i,attempt in enumerate(attempts[:2],1):
            if 'error' in attempt:
                continue
            try:
                raw=json.loads(attempt['answer'])
                answer=validate(role,ctx,raw)
            except (Hold,ValueError,TypeError):
                continue
            self.records.append(dict(key=key,attempt=i,normalized=answer!=raw,answer=answer))
            return answer,key,True
        reason='Provider unavailable' if all('error' in a for a in attempts[:2]) else 'Invalid evidence'
        self.records.append(dict(key=key,error=reason))
        raise Hold(reason)


def run():
    os.environ['VERIFLOW_ENGINE']='langgraph'
    model=EvidenceReplay()
    world=load('shift')
    runs=[]
    for case in world['cases']:
        with tempfile.TemporaryDirectory() as tmp:
            runs.append(shift(Path(tmp),world,case,model,version=5))
    cases=[grade(*args) for args in zip(runs,world['cases'],load('expected'),strict=True)]
    for i,c in enumerate(cases,1):
        print(i,c['failures'] or 'PASS')
    assessments=model.records
    model.records=[]
    probes=[]
    for facts,example,expected in examples():
        try:
            answer,_,_=model.predict('research',dict(facts,acceptance=dict(example=example,format='clauses')))
            passed=(answer['choice']=='fit')==expected
        except Hold:
            passed=False
        probes.append(dict(example=example,expected_fit=expected,passed=passed,**model.records[-1]))
    result=dict(engine='langgraph',qualification_version=5,source='offline raw proposal replay',
                passed=sum(not c['failures'] for c in cases),cases=cases,assessments=assessments,probes=probes)
    print(result['passed'],'of',len(cases),'and',sum(p['passed'] for p in probes),'of',len(probes),'probes')
    path=OUT/'example-replay.json'
    if path.exists():
        def outcomes(r):
            return (r['assessments'],r['probes'],[(c['checks'],c['trace']['receipts'],c['trace']['proof']) for c in r['cases']])
        if outcomes(json.loads(path.read_text()))!=outcomes(result):
            raise ValueError('Results changed')
    else:
        save(path,result)
    return result


if __name__=='__main__':
    run()
