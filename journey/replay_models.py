"""Replay a recorded benchmark against the actual local Week 2 sandbox without network."""
import json
from desk import ROOT, digest, encode
from intelligence import prompt, validate
from run import CASES, run

class Recorded:
    def __init__(self, folder):
        self.rows={}
        self.used=set()
        for call in json.loads((folder/'calls.json').read_text()):
            key=digest(['nvidia',call['messages']])
            assert key==call['request']
            if 'answer' in call:
                self.rows[key]=json.loads(call['answer'])
    def predict(self,role,ctx):
        key=digest(['nvidia',prompt(role,ctx)])
        self.used.add(key)
        return validate(role,ctx,self.rows[key]),key,True

if __name__=='__main__':
    folder=ROOT/'evals/agents/nvidia-4'
    g=Recorded(folder)
    for case in CASES:
        result=run(case,g)
        expected=json.loads((folder/(case+'.json')).read_text())
        assert result['receipts']==expected['receipts'],case
        assert result['checks']==expected['checks'],case
    assert g.used==set(g.rows)
    print(f'Offline NVIDIA replay matched {len(CASES)} journeys from {len(g.used)} scoped prompts')
