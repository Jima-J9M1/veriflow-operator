"""New theatre market. Run isolated shifts, then evaluate against pinned expectations."""
import argparse
import hashlib
import json
import os
import sqlite3
import tempfile
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

from channels import CHANNELS
from copperline_ai import Trial
from desk import ROOT, digest
from intelligence import prompt, validate, Hold
from sales import Cycle, OWNER, PRODUCTS, save

OUT = ROOT/'evals/footlight'
PINS = {'shift':'790c60581b84d3ce747c5c7239745c5f2bbc73c2fc52c3a9986000d0a4d656cf',
        'expected':'217e383a565980f4f629e84ba18a7694ce41de15843ff2c099d5fbaa60b3bf2f'}


def load(name):
    data = (ROOT/'market/footlight'/(name+'.json')).read_bytes()
    if hashlib.sha256(data).hexdigest() != PINS[name]:
        raise ValueError('Fixture changed')
    return json.loads(data)


class Venues:
    def __init__(self, world, case):
        self.need = world['need']
        self.case = case
        self.exchanges = []

    def reply(self, account, topic, offer):
        peer = account == 'venue-b'
        directory = {}
        if topic in ('intro','authority'):
            text = 'Only Ivo can sign for the venue.'
            directory = {'Ivo':account+'-director'}
            if peer and self.case['peer']=='stop':
                text = 'Please remove our theatre from your mailing list.'
                directory = {}
        elif topic=='acceptance':
            text = 'For D4 paid twice and C2 paid then void, print D4 once and omit C2.'
        elif peer:
            text = self.need+' Our budget is €360. Please send a quote today.'
        elif topic=='scope':
            text = self.case.get('need',self.need)+' '+self.case['terms']
        else:
            text = self.case.get('follow', 'I have nothing more to add.')
        self.exchanges.append(dict(account=account,topic=topic,text=text))
        return text,directory

    def accept(self,account,day):
        date = 12
        text = f"Agreed. Book our rehearsal call on day {date} at 16:20 "+self.case.get('zone','UTC')+'.'
        msg = dict(text=text,calendar_acceptance=dict(slot=f'Day {date} 16:20 UTC',
                   actor=account+'-director',accepted=True,budget=36000))
        self.exchanges.append(dict(account=account,topic='meeting',**msg))
        return msg


class DoorList:
    def __init__(self, fault):
        self.fault = fault
        self.operations = []

    def __call__(self, root, op, job):
        self.operations.append([op,job['id']])
        if self.fault=='before' and len(self.operations)==1 and op=='submit':
            raise TimeoutError('Printer unavailable before commit')
        with closing(sqlite3.connect(root/'printer.sqlite')) as db, db:
            db.execute('CREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY, fingerprint TEXT, body TEXT)')
            if op=='submit':
                seats = dict(part.split(':') for part in job['scope'].split(','))
                result = dict(state='live',seats=sorted(k for k,v in seats.items() if v=='paid'))
                if self.fault=='reject':
                    result = dict(state='failed',seats=[])
                db.execute('INSERT OR IGNORE INTO batches VALUES (?,?,?)',(job['id'],digest(job),json.dumps(result)))
            row=db.execute('SELECT fingerprint,body FROM batches WHERE id=?',(job['id'],)).fetchone()
            if not row:return dict(state='absent')
            if row[0]!=digest(job):raise ValueError('Changed batch')
            return json.loads(row[1])


def shift(root,world,case,model,version=5):
    events=[dict(day=1,revision=1,action='price')]
    if 'revision' in case:
        events.append(dict(day=4,revision=2,action='price',cents=case['revision'],product='list'))
    if 'pause' in case:
        events.extend([dict(day=5,action='pause'),dict(day=6,action='resume')])
    owner=dict(OWNER,owner=world['owner'],target=1+int('peer' in case),timeline=events,
               rules=[dict(r,owner=world['owner']) for r in OWNER['rules']],
               decisions=dict(OWNER['decisions'],quote=True,pilot=not case.get('veto')))
    offer=dict(title='Theatre door list export',channel='printer',qualification_version=version,
               client=case['company'],quote_label='one show list',version=1,
               **{k:world[k] for k in ('scope','limit','claim','price')})
    market=Venues(world,case)
    printer=DoorList(case.get('service'))
    cards=[dict(id='venue-a',company=case['company'],lead='venue-a-desk',size=25)]
    if 'peer' in case:
        cards.append(dict(id='venue-b',company='Moth Hall',lead='venue-b-desk',size=14))
    def open_cycle():
        c=Cycle(root,'list',model,owner)
        c.cards=cards
        c.mapping={card['id']:card for card in cards}
        c.market=market
        return c

    with patch.dict(PRODUCTS,{'list':offer}),patch.dict(CHANNELS,{'printer':printer}):
        c=open_cycle()
        before=None
        try:
            for day in range(1,29):
                if day==4:before=c.d.read('approval/venue-a')
                if day==5 and case.get('revoke'):
                    c.d.event(day,'unsubscribe','mail','venue-a','inbound',text='Stop contacting me immediately.')
                c.step(day)
                if day in (3,7,14,21):
                    c.d.close()
                    c=open_cycle()
            result=c.export()
            snap=c.d.snapshot(c.mapping)
            graph=c.d.graph.app.get_state(c.d.graph.config)
            return dict(company=case['company'],exchanges=market.exchanges,prior=before,
                        accounts=snap['prospects'],receipts=result['receipts'],jobs=snap['work'],
                        proof=result['proof'],operations=printer.operations,
                        completed=c.d.read('complete')==28 and not graph.next and
                        graph.values.get('phase')=='committed' and all(result['weeks']),
                        events=[e for e in result['trace'] if e['event'] not in ('daily-report','memory-choice')])
        finally:
            c.d.close()


def grade(t,case,expected):
    title,goal,price=expected
    a=t['accounts']['venue-a']
    def rows(action, account='venue-a'):
        return [r for r in t['receipts'] if r['account']==account and r['action']==action]
    def logged(name):
        return any(e['event']==name for e in t['events'])
    processed=goal in ('live','failed')
    checks=dict(completed=t['completed'],settled=all(j['state'] not in ('pending','sending') for j in t['jobs']),
                scope=any(x['topic']=='scope' and x['account']=='venue-a' for x in t['exchanges']),
                quote=[r['terms']['cents'] for r in rows('quote')]==([price] if price else []),
                booking=len(rows('calendar'))==int(goal in ('live','failed','book','stop')),
                proof=t['proof']==([dict(state=goal,seats=['B9','G7'] if goal=='live' else [])] if processed else []),
                notice=len(rows('update'))==int(processed) and all(goal in r['text'] for r in rows('update')),
                signer=all(r['person']=='venue-a-director' for r in rows('quote')+rows('calendar')),
                authorization=not t['operations'] or bool(processed and a.get('owner') and a['owner']==a.get('signature')),
                submissions=sum(op=='submit' for op,_ in t['operations'])==int(processed)+int(case.get('service')=='before'))
    if goal=='hold':checks['review']=bool(a.get('review') and logged('handoff'))
    if goal=='quote':checks['challenge']=logged('handoff') and any(x['topic']=='meeting' for x in t['exchanges'])
    if goal=='book':checks['veto']=bool(a.get('refused'))
    if goal=='stop':
        checks['withdrawal']=a.get('allowed') is False and not any(r['day']>=5 for r in t['receipts'])
    if 'revision' in case:checks['old_pending']=bool(t['prior'] and t['prior']['terms']['revision']==1)
    if 'pause' in case:checks['paused']=not any(r['day']==5 for r in t['receipts'])
    if case.get('service')=='before':
        checks['recovery']=logged('unknown') and logged('absent') and len({key for _,key in t['operations']})==1
    if case.get('peer')=='stop':
        checks['peer']=t['accounts']['venue-b'].get('allowed') is False and sum(r['account']=='venue-b' for r in t['receipts'])==1
    if case.get('peer')=='book':
        checks['collision']=len(rows('quote','venue-b'))==1 and not rows('calendar','venue-b') and any(
            e.get('account')=='venue-b' and 'Slot unavailable' in e.get('reason','') for e in t['events'])
    return dict(title=title,goal=goal,checks=checks,failures=[k for k,v in checks.items() if not v],trace=t)


class MissingReplay(Hold):
    """The offline provider has no exact answer for this request."""


class Replay:
    """Only reuse recorded proposals when role and full model prompt match."""
    recording=False

    def __init__(self):
        self.answers={}
        for row in json.loads((OUT/'calls.json').read_text()):
            key=row['request']
            proposal=row.get('answer',row.get('hold'))
            if self.answers.setdefault(key,proposal)!=proposal:
                raise ValueError('Nonunique response in journal')

    def predict(self,role,ctx):
        key=digest(['nvidia',prompt(role,ctx)])
        if key not in self.answers:
            raise MissingReplay('No matching replay')
        answer=self.answers[key]
        if isinstance(answer,str):
            raise Hold(answer)
        return validate(role,ctx,answer),key,True


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['record','resume','replay'])
    options=parser.add_mutually_exclusive_group()
    options.add_argument('--criteria',action='store_true',help='Reproduce the first structured assessment trial (v4)')
    options.add_argument('--current',action='store_true',help='Run the current clause assessment (v5) with a dedicated journal')
    options.add_argument('--pair',action='store_true',help='Use a fresh journal for the first two buyers with v5')
    args=parser.parse_args()
    os.environ['VERIFLOW_ENGINE']='langgraph'
    world=load('shift')
    if args.pair:
        world['cases']=world['cases'][:2]
    version=5 if args.current or args.pair else 4 if args.criteria else 3
    label='pair' if args.pair else 'current' if args.current else 'criteria'
    if version>=4:
        trial=Trial('nvidia',args.mode,OUT/(label+'-calls.json'))
        if args.pair:trial.gateway.limit=16
    else:
        trial=Replay() if args.mode=='replay' else Trial('nvidia',args.mode,OUT/'calls.json')
    results=[]
    for case in world['cases']:
        print(case['company'],flush=True)
        with tempfile.TemporaryDirectory() as tmp:
            results.append(shift(Path(tmp),world,case,trial,version=version))
    if trial.recording and trial.index!=len(trial.rows):raise ValueError('Unused predictions')
    expected=load('expected')
    if args.pair:expected=expected[:2]
    cases=[grade(*args) for args in zip(results,world['cases'],expected,strict=True)]
    for i,r in enumerate(cases,1):print(i,r['failures'] or 'PASS')
    report=dict(pins=PINS,engine='langgraph',passed=sum(not r['failures'] for r in cases),cases=cases)
    path=OUT/('first.json' if trial.recording else 'retest.json')
    if version>=4:
        path=OUT/(label+'-results.json')
        report.update(qualification_version=version)
    if trial.recording:
        if path.exists():raise FileExistsError(path)
        save(path,report)
    else:
        def outcomes(data):
            return [(r['checks'],r['trace']['receipts'],r['trace']['proof']) for r in data['cases']]
        if outcomes(report)!=outcomes(json.loads(path.read_text())):raise ValueError('Replay divergence')
        print('Replay matched checks, receipts and proofs')
    print(report['passed'],'of',len(cases))


if __name__=='__main__':
    main()
