"""Repeat campaign checkpoints and measure the effect of scoping context."""
from collections import defaultdict
import json
import random
import tempfile
from pathlib import Path
from sales import ROOT,Meter,Cycle,checks,save,encode

def compare_context(trace):
    histories=defaultdict(list)
    result=defaultdict(lambda:dict(decisions=0,scoped_bytes=0,with_prior_replies_bytes=0))
    for t in trace:
        k=t.get('account')
        if t['event']=='proposal':
            row=result[t['agent']]
            row['decisions']+=1
            row['scoped_bytes']+=t['bytes']
            row['with_prior_replies_bytes']+=len(encode(dict(**t['context'],thread=histories[k])).encode())
        if t['event']=='buyer-reply':histories[k].append(t['text'])
    return dict(result)

def repeat(product,trial):
    base=ROOT/'traces'/f'{product}-{trial}'
    recorded=json.loads((base/'run.json').read_text())
    results=[]
    for seed in range(5):
        stops=sorted(random.Random(seed).sample(range(1,28),4))+[28]
        with tempfile.TemporaryDirectory() as tmp:
            for stop in stops:
                run=Cycle(Path(tmp),product,Meter(base/'calls.json',False))
                try:result=run.run(stop=stop)
                finally:run.d.close()
        tested=checks(result)
        tested['receipt_match']=result['receipts']==recorded['receipts']
        # Fresh Factory workspaces create separate releases. Compare each release
        # to its own confirmed order, then compare verified effects across runs.
        def effects(report):
            return [{k:v for k,v in p.items() if k!='release'} for p in report['proof']]
        def consistent(report):
            status=[t['receipt'] for t in report['trace'] if t.get('action')=='pilot'
                    and t['event'] in ('confirmed','reconciled')]
            return len(status)==len(report['proof'])==1 and status[0]['state']=='live' and (
                status[0]['commit']==report['proof'][0].get('release',report['proof'][0].get('commit')))
        tested['release_matches_own_status']=consistent(recorded) and consistent(result)
        tested['delivery_effects_match']=effects(result)==effects(recorded)
        results.append(dict(seed=seed,proof=result['proof'],stop_days=stops,checks=tested,passed=all(tested.values())))
    return dict(trials=results,all_five=all(x['passed'] for x in results),context=compare_context(recorded['trace']))

if __name__=='__main__':
    results={k:repeat(k,n) for k,n in [('change',2),('review',1)]}
    save(ROOT/'evals'/'integrated.json',results)
    print('All five restart schedules',[(k,v['all_five']) for k,v in results.items()])
    if not all(v['all_five'] for v in results.values()):raise SystemExit(1)
