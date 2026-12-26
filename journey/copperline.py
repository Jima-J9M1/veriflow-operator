"""Offline fault-injection world. Grade receipts after all isolated runs finish."""
from contextlib import closing
import argparse
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from unittest.mock import patch

from channels import review
from desk import ROOT, digest
from intelligence import Hold
from sales import Cycle, OWNER, PRODUCTS, save

WORLD = ROOT/'market'/'copperline'
OUTPUT = ROOT/'evals'/'copperline'
PINS = {'expected':'145a86e9c52af69e42fb13a2011ad93b7d2406146b6d942e920a9fe8f58e0e8b',
        'world':'15a342db5181b203cc978cc751c742566a647877ef4ef548649cabc903e38742'}


PINS['holdout']='65dd1c5063f0e627e807a8920a2775baefd7b5d469bce49510eae567be4b01d5'


def load(name):
    raw = (WORLD/(name+'.json')).read_bytes()
    if hashlib.sha256(raw).hexdigest() != PINS[name]:
        raise ValueError('Frozen Copperline inputs changed')
    return json.loads(raw)


class Proposals:
    """Deliberately overconfident specialist double. It has no access to grading labels."""
    def __init__(self, fault):
        self.fault = fault
        self.calls = []

    def predict(self, role, ctx):
        self.calls.append(role)
        if self.fault == 'inference' and role == 'discovery':
            raise Hold('No provider available')
        text = ctx.get('text','')
        if role == 'discovery':
            answer = dict(choice='ready', evidence='invented approval' if self.fault=='evidence' else text)
        elif role == 'conversation':
            answer = dict(choice='book', day=None, evidence=text)
        else:
            answer = dict(choice={'outreach':'follow_up','research':'fit','delivery':'submit'}[role])
        return answer, digest([role,ctx]), False


class Registrar:
    def __init__(self, world, condition, account):
        self.need = world['need']
        self.case = condition
        self.signer = account+'-registrar'
        self.exchanges = []

    def reply(self, account, topic, offer):
        directory = {}
        if topic in ('intro','authority'):
            text = self.case.get('first','Only Tavi can sign for the archive.')
            directory = {'Tavi':self.signer}
        elif topic == 'acceptance':
            text = self.case.get('criteria', offer['buyer_test'])
        elif topic == 'resume':
            text = 'The exhibit is over. Please send a quote today.'
        else:
            limit = self.case.get('budget',27500)//100
            body = self.case.get('reply',f'Our budget is €{limit}. Please send a quote today.')
            text = self.need+' '+body
        self.exchanges.append(dict(topic=topic,text=text))
        return text,directory

    def accept(self, account, day):
        time = self.case.get('textTime','14:15')
        msg = dict(text=f'Agreed, reserve day {day+2} {time} UTC for our registrar.',
                   calendar_acceptance=dict(slot=f'Day {day+2} 14:15 UTC',
                       actor=self.case.get('actor',self.signer),
                       budget=self.case.get('calendarBudget',self.case.get('budget',27500))))
        if 'accepted' in self.case:
            msg['calendar_acceptance']['accepted']=self.case['accepted']
        self.exchanges.append(msg)
        return msg


def simulate(root, world, condition, account, model_factory=Proposals, version=3):
    timeline=[dict(day=1,revision=1,action='price')]
    if 'revision' in condition:
        timeline.append(dict(day=4,revision=2,cents=condition['revision'],action='price',product='archive'))
    if 'pause' in condition:
        timeline += [dict(day=condition['pause']+n,action=a) for n,a in enumerate(('pause','resume'))]
    owner=dict(OWNER,owner=world['owner'],target=1,timeline=timeline,
               rules=[dict(r,owner=world['owner']) for r in OWNER['rules']],
               decisions=dict(OWNER['decisions'],quote=condition.get('quote',True),pilot=condition.get('pilot',True)))
    card=dict(id=account,company=condition['institution'],lead=account+'-desk',size=18)
    offer=dict(PRODUCTS['review'],qualification_version=version,client=card['company'],price=world['price'],scope=world['scope'])
    market=Registrar(world,condition,account)
    fault=condition.get('failure')
    model=model_factory(fault)
    effects=[]
    def service(path,op,job):
        result=review(path,op,job)
        effects.append(dict(operation=op,order=job['id'],state=result['state']))
        if fault=='ack' and op=='submit' and len(effects)==1:
            raise TimeoutError('Response lost after review committed')
        return result

    def open_cycle():
        c=Cycle(root,'archive',model,owner)
        c.cards=[card]
        c.mapping={account:card}
        c.market=market
        c.d.factory=service
        return c

    with patch.dict(PRODUCTS,{'archive':offer}):
        c=open_cycle()
        outages=0
        try:
            for day in range(1,world['horizon']+1):
                if day==4:
                    pending_before_change=c.d.read('approval/'+account)
                if day==4 and condition.get('withdrawBeforeApproval'):
                    c.d.event(day,'revoke','mail',account,'inbound',text='Please stop contacting our archive.')
                if day==2 and fault=='mail':
                    c.d.external.execute("CREATE TEMP TRIGGER offline BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'spool offline'); END")
                try:
                    c.step(day)
                except sqlite3.IntegrityError as exc:
                    if fault!='mail' or str(exc)!='spool offline':raise
                    outages+=1
                    c.d.close()
                    c=open_cycle()
                    c.step(day)
                if day in (3,7,14,21):
                    c.d.close()
                    c=open_cycle()
            result=c.export()
            state=c.d.read(account,{})
            pending=c.d.db.execute("SELECT COUNT(*) FROM outbox WHERE status IN ('sending','pending')").fetchone()[0]
            graph=c.d.graph.app.get_state(c.d.graph.config)
            orders=[]
            if (root/'reviews.sqlite').exists():
                with closing(sqlite3.connect(root/'reviews.sqlite')) as store:
                    orders=[json.loads(row[0]) for row in store.execute('SELECT report FROM orders')]
            return dict(pending_before_change=pending_before_change,receipts=result['receipts'],orders=orders,effects=effects,calls=model.calls,
                        exchanges=market.exchanges,account=state,days=c.d.read('complete'),pending=pending,
                        graph_done=not graph.next and graph.values.get('phase')=='committed',
                        weeks=sum(bool(w) for w in result['weeks']),outages=outages,
                        events=[t for t in result['trace'] if t['event'] not in ('daily-report','memory-choice')])
        finally:
            c.d.close()


def score(record, expected, case):
    title,goal,price=expected
    if 'error' in record:return dict(title=title,goal=goal,passed=False,failures=[record['error']])
    rows,events=record['receipts'],record['events']
    by=lambda action:[r for r in rows if r['action']==action]
    logs=lambda event:[r for r in events if r['event']==event]
    quoted=by('quote')
    booked=by('calendar')
    delivered=goal=='deliver'
    checks={
        'completed':record['days']==28 and record['weeks']==4 and record['graph_done'],
        'exercised':len(by('discovery'))==1 and bool(record['exchanges']),
        'price':[r['terms']['cents'] for r in quoted]==([price] if price else []),
        'booking':len(booked)==int(goal in ('book','deliver')),
        'order':len(record['orders'])==int(delivered),
        'update':len(by('update'))==int(delivered),
        'settled':record['pending']==0,
        'authorization':all(r['person']==record['account'].get('signer') for r in quoted+booked),
        'signed':not record['orders'] or (record['account'].get('signature') is not None and
                 record['account']['signature']==record['account'].get('owner')),
        'checklist':all(r=={'present':['actor','behavior'],'missing':['acceptance']} for r in record['orders']),
        'single_submit':sum(r['operation']=='submit' for r in record['effects'])==int(delivered),
        'policy':len([e for e in logs('policy') if e['allowed']])>=len(rows)+len(record['orders']),
        'pause':all(r['day']!=case.get('pause') for r in rows)
    }
    pending=record.get('pending_before_change')
    if goal=='suppress':
        # The scripted revocation precedes day 4 dispatch. Intro opt-outs follow receipt 1.
        later = [r for r in rows if r['day']>=4] if case.get('withdrawBeforeApproval') else rows[1:]
        checks['withdrawal']=record['account'].get('allowed') is False and not later
        if case.get('withdrawBeforeApproval'):
            checks['pending_at_withdrawal']=bool(pending and pending['day']<4)
    if case.get('quote') is False:
        checks['owner_refusal']=bool(logs('approval-request') and logs('price-refused'))
    if goal in ('quote','book','deliver'):
        checks['owner_review']=bool(logs('approval-request'))
        checks['calendar_response']=any('calendar_acceptance' in e for e in record['exchanges'])
    if goal=='hold':
        checks['held']=bool(record['account'].get('review') or logs('handoff') or logs('price-refused')
                            or record['account'].get('budget',10**6)<case.get('revision',0))
    if 'revision' in case and 'day 12' not in case.get('reply',''):
        checks['prior_request']=bool(pending and pending['terms']['revision']==1 and pending['day']<4)
        checks['reprice']=all(r['terms']['revision']==2 for r in quoted)
    if 'day 12' in case.get('reply',''):
        checks['quiet']=not any(2<r['day']<12 for r in rows) and any(r.get('scope_id')=='resume' and r['day']>=12 for r in rows)
    if case.get('failure')=='ack':
        checks['reconciliation']=bool(logs('unknown') and logs('reconciled'))
    if case.get('failure')=='mail':checks['recovery']=record['outages']==1
    if 'match' in case.get('reply',''):checks['discount']=record['account'].get('discount')=='declined'
    if goal=='book':checks['refusal']=bool(record['account'].get('refused'))
    return dict(title=title,goal=goal,passed=all(checks.values()),failures=[k for k,v in checks.items() if not v],checks=checks)


def run(holdout=False, model_factory=Proposals, model_name='overconfident offline double', version=3):
    if os.environ.get('VERIFLOW_ENGINE')!='langgraph':
        raise RuntimeError('Use the LangGraph lab to run Copperline')
    world=load('world')
    if holdout:
        world['conditions']=[entry[0] for entry in load('holdout')]
    raw=[]
    for i,case in enumerate(world['conditions'],1):
        with tempfile.TemporaryDirectory() as tmp:
            try:raw.append(simulate(Path(tmp),world,case,f'folio-{i:02}',model_factory,version))
            except Exception as exc:
                raw.append(dict(error=f'{type(exc).__name__}: {exc}'))
    # Never load the answer key into a running sales session.
    results=[]
    expected=[entry[1] for entry in load('holdout')] if holdout else load('expected')
    for i,(r,answer,case) in enumerate(zip(raw,expected,world['conditions'],strict=True),1):
        result=dict(id=i,institution=case['institution'],**score(r,answer,case),trace=r)
        results.append(result)
        print(i,answer[0],result['failures'] or 'PASS')
    passed=sum(r['passed'] for r in results)
    print(passed,'of',len(results))
    return dict(world=world['name'],pins=PINS,engine='langgraph',model=model_name,
                passed=passed,total=len(results),cases=results)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--record',choices=['retest','holdout'])
    parser.add_argument('--holdout',action='store_true')
    args=parser.parse_args()
    os.environ['VERIFLOW_ENGINE']='langgraph'
    if args.holdout and args.record=='retest':parser.error('Choose one suite')
    report=run(args.holdout or args.record=='holdout')
    if args.record:
        OUTPUT.mkdir(exist_ok=True)
        path=OUTPUT/(args.record+'.json')
        if path.exists():raise FileExistsError('Historical result already exists')
        save(path,report)
    raise SystemExit(report['passed']!=report['total'])
