"""Check approval persistence against the original Atlas owner delays."""
from copy import deepcopy
from atlas import PROFILE, PRODUCTS, Invalid, run
from collections import Counter

original=deepcopy(PRODUCTS)
frames=[]
result=run(PROFILE,frames.append)
assert PRODUCTS==original
assert [f['day'] for f in frames]==list(range(1,29))
assert result['operations']==[op for f in frames for op in f['operations']]
assert len(result['companies'])==150
assert Counter(a['status'] for a in result['cases'])==dict(Booked=51,Held=90,Missed=9)
assert [r['receipts'] for r in result['recovery']]==[1,1]
assert any(o['day']==10 and o['title']=='Revise booking target' and o['output']['target']==14 for o in result['operations'])
assert [p['delay'] for p in PROFILE['products']]==[1,2,3]
for p in PROFILE['products']:
    rows=[a for a in result['cases'] if a['product']==p['name']]
    assert len(rows)==50 and sum(a['status']=='Booked' for a in rows)==17
    for row in rows:
        assert len(row['requests'])<=1
        if not row['requests']:continue
        due=row['requests'][0]+p['delay']
        decisions=[o['day'] for o in result['operations'] if o['account']==row['card']['id'] and o['title']=='Scripted price decision']
        assert decisions==([due] if due<=28 else [])
        assert bool(decisions)==any(r['action']=='quote' for r in row['receipts'])
assert result['cases'][0]['receipts'][-1]['slot']=='Day 5 09:00 UTC'
assert all(len(a['receipts'])<=1 for a in result['cases'] if a['scenario']=='Opt-out')
cfg=deepcopy(PROFILE)
for p in cfg['products']:p['delay']=1
control=run(cfg)
assert Counter(a['status'] for a in control['cases'])==dict(Booked=51,Held=90,Missed=9)
assert all(a['scenario']=='Ready' for a in control['cases'] if a['status']=='Booked')
cfg['products'][0]['approve']=False
cfg['products'][1]['price']=851
assert not any(r['action']=='quote' for a in run(cfg)['cases'][:100] for r in a['receipts'])
cfg['products'][2]['delay']=False
try:run(cfg)
except Invalid:pass
else:raise AssertionError('Invalid delay accepted')
assert PRODUCTS==original
print('Atlas baseline, short approvals, owner refusal, budget and validation passed')
