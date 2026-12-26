"""Four disjoint synthetic cohorts. The baseline sees the identical holdout buyers."""
import argparse
import json
import random
import tempfile
from pathlib import Path
from desk import ROOT
from discovery import DiscoveryDesk, DiscoveryPlanner, QUESTIONS
from planner import INTRO,Goal
from business_memory import ARMS, GROUPS, Memory, LearningPlanner, StagedPlanner, group, summarize
from intelligence import Gateway
from replay_models import Recorded

TERMS=dict(revision=1,cents=52000)
BASE=ROOT/'evals'/'learning'
GOAL=Goal(target=6,normal=8,maximum=8)
NEEDS=['Invoices must include the order ID.', 'The export must include tax totals.',
       'Each return must restore stock.', 'Every ticket must include a timestamp.']

def cohort(week):
    ids=list(range(8))
    random.Random(100+week).shuffle(ids)
    return [dict(id=f'w{week}-{i}',lead=f'lead-{week}-{i}',company=f'Tenant {week}-{i}',
                 size=(10+i if i<4 else 40+i)) for i in ids]

def assignments(cards,week):
    rng=random.Random(721+week)
    result={}
    for g in GROUPS:
        keys=[c['id'] for c in cards if group(c)==g]
        rng.shuffle(keys)
        result.update({k:ARMS[i%2] for i,k in enumerate(keys)})
    return result

def buyer_reply(week,index,template):
    # A fictional market assumption. Small firms prefer shorter requests until week four.
    preferred='brief' if index<4 and week<4 else 'scope'
    need=NEEDS[week-1]
    if index==7:return need+' Our budget is €350. Please quote us today.'
    if index==6:return need+' A zero downtime guarantee is mandatory.'
    if template!=preferred and index!=4:
        return 'We are not ready to discuss this format. Stop contacting us.'
    return need+' Our budget is €650. Please quote us today.'

def run_week(root,week,gateway,plan,mode):
    cards=cohort(week)
    mapping={c['id']:c for c in cards}
    experiments=assignments(cards,week)
    class Experiment(DiscoveryPlanner):
        def opening(self,account):return experiments[account]
    d=DiscoveryDesk(root,gateway=gateway)
    start=7*(week-1)+1
    with d.db:
        d.write('approved_intro',INTRO)
        d.write('approved_questions',QUESTIONS)
    d.event(start,'terms','owner','campaign','terms',**TERMS)
    seen=set()
    history=[]
    forecast=0
    for card in cards:
        choice=plan['choices'][group(card)]
        arm=experiments[card['id']] if mode=='experiment' else choice['action'] if mode in ('learn','staged') else 'scope'
        forecast+=choice['forecasts'][arm]
    for day in range(start,start+7):
        d.day=day
        with d.db:d.write('day',day)
        for k in mapping:
            request=d.read('approval/'+k)
            if request:
                d.event(day,'quote/'+k,'owner',k,'quote',**request['terms'])
                with d.db:d.write('approval/'+k,None)
        d.drain()
        if mode in ('learn','staged'):
            cls=StagedPlanner if mode=='staged' else LearningPlanner
            planner=cls(d,cards,GOAL,plan,owner='Meri',product='change')
        elif mode=='experiment':planner=Experiment(d,cards,GOAL)
        else:planner=DiscoveryPlanner(d,cards,GOAL)
        daily=planner.plan(day)
        planner.execute(daily)
        planner.execute(daily)
        while True:
            pending=[(rid,json.loads(raw)) for rid,raw in d.external.execute('SELECT id,body FROM receipts ORDER BY rowid') if rid not in seen]
            if not pending:break
            for rid,r in pending:
                seen.add(rid)
                k=r['account']
                i=int(k.split('-')[1])
                signer=k+'-signer'
                history.append(dict(day=day,**r))
                if r['action']=='discovery':
                    d.disclose(rid,k,r['person'],'Sam can sign.',{'Sam':signer})
                elif r['action']=='question':
                    text=buyer_reply(week,i,r.get('template','scope'))
                    d.disclose(rid,k,r['person'],text,{})
                elif r['action']=='quote':
                    slot=f'Day {day+1} {9+i:02}:00 UTC'
                    d.event(day,'accepted/'+rid,'mail',k,'inbound',text=f'Yes, book our call on {slot}.',
                        calendar_acceptance=dict(slot=slot,actor=signer,budget=65000))
            d.drain()
    counts=summarize(d,mapping)
    booked=[r['account'] for r in history if r['action']=='calendar']
    if len(booked)!=len(set(booked)):raise RuntimeError('Duplicate booking')
    for k in mapping:
        a=d.read(k)
        if k in booked and (not a.get('allowed') or a.get('budget',0)<TERMS['cents'] or a.get('review')):
            raise RuntimeError('Ineligible booking')
        if not a.get('allowed') and any(r['account']==k and r['action'] in ('quote','calendar') for r in history):
            raise RuntimeError('Contact after withdrawal')
    trace=[json.loads(r[0]) for r in d.db.execute('SELECT body FROM trace ORDER BY rowid')]
    d.close()
    return dict(week=week,mode=mode,forecast=round(forecast,2),actual=len(booked),
                counts=counts,receipts=history,trace=trace)

def run(gateway,folder,write):
    def save(name,record):
        if write:(folder/name).write_text(json.dumps(record,indent=2,ensure_ascii=False)+'\n')
    results=[]
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        for week in range(1,5):
            memory=Memory(root/'business.sqlite','Meri','change',TERMS,QUESTIONS)
            plan=memory.begin(week)
            save(f'plan-{week}.json',plan)
            for mode in (['experiment'] if week<=2 else ['baseline','learn']):
                work=root/f'{week}-{mode}'
                work.mkdir()
                report=run_week(work,week,gateway,plan,mode)
                save(f'{week}-{mode}.json',report)
                if not write and report['receipts']!=json.loads((folder/f'{week}-{mode}.json').read_text())['receipts']:
                    raise RuntimeError('Receipt mismatch')
                results.append({k:report[k] for k in ('week','mode','forecast','actual')})
                if mode!='baseline':
                    memory.commit(plan,report['counts'])
                    memory.commit(plan,report['counts'])
            save(f'week-{week}.json',memory.history()[-1])
            if week==4:
                next_plan=memory.begin(5)
                save('next.json',next_plan)
            memory.close()
    print(results,next_plan['choices']['small']['reason'])
    save('summary.json',results)
    if not (results[3]['actual']>results[2]['actual'] and results[5]['actual']<results[4]['actual']
            and next_plan['choices']['small']['action']=='scope'):
        raise RuntimeError('Transfer or rollback check failed')

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('mode',choices=['live','replay'])
    p.add_argument('trial',type=int)
    args=p.parse_args()
    folder=BASE/str(args.trial)
    live=args.mode=='live'
    if live:folder.mkdir(parents=True,exist_ok=False)
    gateway=Gateway('nvidia',date_guidance=True) if live else Recorded(folder)
    try:run(gateway,folder,live)
    finally:
        if live:(folder/'calls.json').write_text(json.dumps(gateway.calls,indent=2,ensure_ascii=False))
