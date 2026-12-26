"""Kill only a disposable local replay worker at a specified receipt boundary."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
from sales import ROOT,Cycle,Meter,checks,save

BASE=ROOT/'traces'/'change-2'
BOUNDARIES=('discovery','quote','calendar','before-submit','pilot','update')

def open_cycle(path):
    return Cycle(path,'change',Meter(BASE/'calls.json',False))

def worker(path,target):
    if target not in BOUNDARIES or not (path/'temporary-worker').is_file():raise ValueError('Invalid recovery fixture')
    run=open_cycle(path)
    drain=run.d.drain
    run.d.drain=lambda:drain(crash=target)
    run.run()
    raise RuntimeError('Missed kill boundary')

def recover(target,expected):
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp)
        (work/'temporary-worker').touch()
        child=subprocess.run([sys.executable,str(Path(__file__).resolve()),tmp,target],timeout=60,
                             env={'PATH':os.environ['PATH'],'HOME':tmp,'PYTHONDONTWRITEBYTECODE':'1'})
        if child.returncode!=-signal.SIGKILL:raise RuntimeError('Worker did not terminate as expected')
        run=open_cycle(work)
        try:
            day=run.d.day
            inflight=[json.loads(r[0])['action'] for r in run.d.db.execute("SELECT body FROM outbox WHERE status='sending'")]
            result=run.run()
        finally:run.d.close()
        outcomes=checks(result)
        outcomes['right_boundary']=inflight==[target if target!='before-submit' else 'pilot']
        outcomes['same_receipts']=expected['receipts']==result['receipts']
        outcomes['one_order_two_notices']=result['proof'][0]['notices']==2 and result['proof'][0]['orders']==1
        outcomes['recovery_recorded']=any(t['event']==('absent' if target=='before-submit' else 'reconciled') for t in result['trace'])
        return dict(boundary=target,day=day,inflight=inflight,checks=outcomes,
                    recovery=[t for t in result['trace'] if t['event'] in ('reconciled','absent')],
                    verified=result['proof'],passed=all(outcomes.values()))

if __name__=='__main__':
    if len(sys.argv)==3:worker(Path(sys.argv[1]),sys.argv[2])
    expected=json.loads((BASE/'run.json').read_text())
    records=[]
    for target in BOUNDARIES:
        result=recover(target,expected)
        print('Worker recovery',target,result['passed'],[k for k,v in result['checks'].items() if not v],flush=True)
        records.append(result)
    save(ROOT/'evals'/'worker-recovery.json',records)
    if not all(r['passed'] for r in records):raise SystemExit(1)
