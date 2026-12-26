"""Offline paired benchmark. Run with the optional orchestration environment."""
import argparse
from collections import Counter
from contextlib import ExitStack, contextmanager
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import resource
import signal
import statistics
import subprocess
import sys
import tempfile
from time import perf_counter

from desk import ROOT, digest
from intelligence import Hold
from recovery import BOUNDARIES
from runtime import MAIL
from sales import Cycle, Meter, checks, save
from orchestration.custom import Custom

ENGINES = ('custom', 'langgraph')
TRIALS = {'change': 'change-2', 'review': 'review-1'}
HERE = Path(__file__).resolve()
OUTPUT = ROOT/'evals'/'orchestration.json'


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


@contextmanager
def runner(engine, work, product):
    with ExitStack() as stack:
        meter = Meter(ROOT/'traces'/TRIALS[product]/'calls.json', False)
        cycle = Cycle(work, product, meter)
        stack.callback(cycle.d.close)
        if engine == 'custom':
            yield Custom(cycle)
        elif engine == 'langgraph':
            from langgraph.checkpoint.sqlite import SqliteSaver
            from orchestration.langgraph_runtime import Graph
            db = stack.enter_context(SqliteSaver.from_conn_string(str(work/'graph.sqlite')))
            yield Graph(cycle, db)
        else:
            raise ValueError(engine)


def results(cycle, report, product, scenario):
    folder = ROOT/'traces'/TRIALS[product]
    expected = json.loads((folder/'run.json').read_text())
    trace = report['trace']
    receipts = report['receipts']
    cases = checks(report)
    cases['receipt_parity'] = receipts == expected['receipts']
    # Factory creates a fresh commit on each build. Compare its observable effects.
    def effects(rows):
        return [{k:v for k,v in row.items() if k!='release'} for row in rows]
    cases['delivery_parity'] = effects(report['proof']) == effects(expected['proof'])
    if product=='change':
        cases['release_present'] = bool(report['proof'][0].get('release'))
    cases['no_inflight'] = not cycle.d.db.execute(
        "SELECT 1 FROM outbox WHERE status IN ('pending','sending')").fetchone()
    jobs = [json.loads(b) for b, in cycle.d.db.execute(
        "SELECT body FROM outbox WHERE status='done'")]
    allowed = Counter(e['intent'] for e in trace if e['event']=='policy' and e['allowed'])
    cases['authorized_effects'] = all(allowed[digest(j)] for j in jobs)
    cases['duplicate_events'] = any(t['event']=='duplicate' for t in trace)
    if product == 'change':
        prior = report['weeks'][0]['approvals']['t11']['terms']
        cases['stale_approval_replaced'] = prior == {'cents':48000,'revision':1} and any(
            t['event']=='approval-request' and t['account']=='t11' and t['day']==8
            and t['terms']=={'cents':52000,'revision':2} for t in trace)
        cases['fresh_price'] = [r['terms']['cents'] for r in receipts
                                if r['account']=='t11' and r['action']=='quote'] == [52000]
    if scenario in BOUNDARIES:
        needed='absent' if scenario=='before-submit' else 'reconciled'
        cases['recovery_event'] = any(t['event']==needed for t in trace)
    proposals = [t['request'] for t in trace if t['event']=='proposal']
    calls = cycle.gateway.calls
    cases['no_extra_orders'] = report['proof'][0]['orders'] == 1
    cases['same_prompts'] = set(proposals)=={r['request'] for r in calls}
    require(all(cases.values()), 'Failed: '+str([k for k,v in cases.items() if not v]))
    return dict(checks=cases, receipts=digest(receipts), proposals=len(proposals), prompt_sequence=digest(proposals),
                bookings=sum(r['action']=='calendar' for r in receipts),
                messages=sum(r['action'] in MAIL for r in receipts),
                orders=report['proof'][0]['orders'], live_calls=0,
                archived_requests=len(calls), archived_tokens=sum(c['input']+c['output'] for c in calls))


def worker(work, engine, product, scenario, phase):
    require((work/'disposable').is_file(), 'Must use temporary workspace')
    started = perf_counter()
    with runner(engine, work, product) as run:
        cycle=run.cycle
        setup_ms=(perf_counter()-started)*1000
        if phase=='kill':
            require(scenario in BOUNDARIES, 'Bad crash point')
            drain=cycle.d.drain
            cycle.d.drain=lambda:drain(crash=scenario)
        if phase=='recover':
            pending=[json.loads(b)['action'] for b, in cycle.d.db.execute(
                "SELECT body FROM outbox WHERE status='sending'")]
            require(pending==['pilot' if scenario=='before-submit' else scenario], 'Wrong crash point')
        days=[]
        first=cycle.d.read('complete',0)+1
        for day in range(first,29):
            start=perf_counter()
            if scenario=='approval' and day==9:
                before=cycle.d.external.execute('SELECT count(*) FROM receipts').fetchone()
                token=run.step(day,review='t11')
                require(token and cycle.d.read('complete')==8, 'Did not pause')
                require(before==cycle.d.external.execute('SELECT count(*) FROM receipts').fetchone(),
                        'Effect during review')
                if phase=='pause':
                    (work/'review-token').write_text(token)
                    return {'paused': True}
                require(phase=='resume' and token==(work/'review-token').read_text(), 'Lost review')
                try:
                    run.step(day,review='t11',resume='wrong-id')
                except Hold:
                    pass
                else:
                    raise RuntimeError('Mismatched review accepted')
                run.step(day,review='t11',resume=token)
            else:
                run.step(day)
            days.append((perf_counter()-start)*1000)
        require(phase not in ('kill','pause'), 'Expected interruption did not occur')
        report=cycle.export()
        summary=results(cycle,report,product,scenario)
    peak=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return dict(engine=engine,product=product,scenario=scenario,first_day=first,
                setup_ms=round(setup_ms,2),run_ms=round(sum(days),2),
                day_ms=[round(v,3) for v in days],
                peak_python_mib=round(peak/(1024**2 if sys.platform=='darwin' else 1024),2),
                graph_bytes=sum(p.stat().st_size for p in work.glob('graph.sqlite*')),**summary)


def trial(engine,product,scenario):
    with tempfile.TemporaryDirectory() as temp:
        work=Path(temp)
        (work/'disposable').touch()
        def child(phase):
            p=subprocess.run([sys.executable,str(HERE),'--worker',temp,engine,product,scenario,phase],
                             env={'PATH':os.environ['PATH'],'HOME':temp,'PYTHONDONTWRITEBYTECODE':'1'},
                             text=True,stdout=subprocess.PIPE,timeout=90)
            if phase=='kill':
                require(p.returncode==-signal.SIGKILL, 'Expected worker kill at '+scenario)
                return
            p.check_returncode()
            return json.loads(p.stdout)
        if scenario in BOUNDARIES:
            child('kill')
            return child('recover')
        if scenario=='approval':
            require(child('pause')['paused'],'Review did not suspend')
            return child('resume')
        start=perf_counter()
        data=child('full')
        data['wall_ms']=round(1000*(perf_counter()-start),2)
        return data


def compare(repeats):
    rows=[]
    def pair(product,scenario,index=0):
        runs=[trial(e,product,scenario) for e in (ENGINES if index%2==0 else ENGINES[::-1])]
        require(runs[0]['receipts']==runs[1]['receipts'],'Receipt mismatch')
        if scenario=='full':
            require(runs[0]['prompt_sequence']==runs[1]['prompt_sequence'],'Prompt order changed')
        rows.extend(runs)
        print(product,scenario,index+1,'passed',flush=True)
    for i in range(repeats):
        for product in TRIALS:
            pair(product,'full',i)
    for case in ('approval',*BOUNDARIES):
        pair('change',case)
    medians={}
    for product in TRIALS:
        medians[product]={}
        for e in ENGINES:
            group=[r for r in rows if r['engine']==e and r['product']==product and r['scenario']=='full']
            medians[product][e]={k:round(statistics.median(r[k] for r in group),2)
                                for k in ('setup_ms','run_ms','wall_ms','peak_python_mib','graph_bytes')}
    versions={k:importlib.metadata.version(k) for k in ('langgraph','langgraph-checkpoint-sqlite')}
    save(OUTPUT,dict(python=platform.python_version(),system=platform.system(),arch=platform.machine(),
                     versions=versions,repeats=repeats,median=medians,trials=rows))
    print(json.dumps(medians,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--worker',nargs=5,help=argparse.SUPPRESS)
    parser.add_argument('--repeats',type=int,default=5)
    args=parser.parse_args()
    if args.worker:
        print(json.dumps(worker(Path(args.worker[0]),*args.worker[1:])))
    elif args.repeats<1:
        parser.error('At least one repetition required')
    else:
        compare(args.repeats)
