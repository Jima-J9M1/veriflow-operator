"""Synthetic market adapter and independent receipt checks for the daily planner."""
import argparse
import json
import tempfile
from pathlib import Path
from desk import ROOT, Operator, PRODUCT
from planner import Planner, Goal, INTRO
from intelligence import Gateway, Hold
from replay_models import Recorded

BASE=ROOT/'evals'/'campaign'
CARDS=json.loads((ROOT/'market/public-cards.json').read_text())
TIMELINE=json.loads((ROOT/'market/owner.json').read_text())['timeline']

class CampaignReplay(Recorded):
    def __init__(self,folder):
        super().__init__(folder)
        self.exhausted=len(json.loads((folder/'calls.json').read_text()))==40

    def predict(self,role,ctx):
        try:
            return super().predict(role,ctx)
        except KeyError:
            if self.exhausted and set(self.rows)<=self.used:
                raise Hold('Free request cap')
            raise

class Market:
    def __init__(self,slow):
        self.private={t['id']:t for t in json.loads((ROOT/'market/teams.json').read_text())}
        self.seen=set()
        self.slow=slow
        self.deliveries=[]
        self.stops={}
        self.calls=[]
        self.reviews=[]

    def morning(self,d,day):
        d.day=day
        with d.db:d.write('day',day)
        for event in TIMELINE:
            if event['day']!=day:continue
            if 'revision' in event:
                d.event(day,f'terms/{day}','owner','campaign','terms',revision=event['revision'],
                        cents=event.get('cents',PRODUCT['price']))
            if event['action'] in ('pause','resume'):
                d.event(day,f'switch/{day}','owner','campaign','pause',value=event['action']=='pause')
        if d.read('paused'):return
        for k in self.private:
            request=d.read('approval/'+k)
            if request and request['day']<day:
                # The simulated owner responds independently one day later, even to stale requests.
                d.event(day,f"decision/{k}/{request['day']}",'owner',k,'quote',**request['terms'])
                with d.db:d.write('approval/'+k,None)
        d.drain()
        self.respond(d)

    def respond(self,d):
        day=d.day
        def inbound(k,text,label,**extra):
            if d.team:
                d.event(day,f'{label}/{k}/{day}','mail',k,'inbound',text=text,**extra)
            elif label=='meeting':
                d.event(day,f'{label}/{k}/{day}','mail',k,label,accepted=True,**extra['calendar_acceptance'])
            else:
                d.event(day,f'{label}/{k}/{day}','mail',k,label,text=text,due=None)
        while True:
            rows=list(d.external.execute('SELECT id,body FROM receipts ORDER BY rowid'))
            pending=[(rid,json.loads(raw)) for rid,raw in rows if rid not in self.seen]
            if not pending:return
            for rid,r in pending:
                self.seen.add(rid)
                k,action=r['account'],r['action']
                self.deliveries.append(dict(day=day,**r))
                t=self.private[k]
                buyer=t['people'][0]
                behavior=buyer['response']
                if action=='discovery':
                    if behavior=='optout':
                        self.stops[k]=day
                        inbound(k,'Stop contacting me, including aliases.','stop')
                        continue
                    if behavior not in ('pilot','call','return','discount') or (self.slow and behavior=='discount'):
                        self.reviews.append(dict(account=k,reply=buyer['public']))
                        with d.db:
                            a=d.read(k)
                            a.update(review=True)
                            d.write(k,a)
                            d.log('handoff',account=k,reason=buyer['public'])
                        continue
                    # Structured referral and qualification supplied by the simulated buyer.
                    a=d.read(k)
                    a.update(person=buyer['id'],signer=buyer['id'],name=buyer['name'],need=buyer['need'],
                             budget=t['budget_eur']*100,fit='fit')
                    if behavior=='return':a.update(waiting_until=22,due=22)
                    with d.db:
                        d.write(k,a)
                        d.log('referral',account=k,signer=a['signer'],need=a['need'],budget=a['budget'],due=a.get('due'))
                    if behavior=='return':continue
                if action in ('discovery','reminder'):
                    if action=='reminder':
                        with d.db:
                            a=d.read(k)
                            a.pop('waiting_until',None)
                            d.write(k,a)
                    inbound(k,'Please quote one scoped change at the current rate.','quote')
                if action=='quote' and day<28:
                    slot=f"Day {day+1} {9+len(self.calls):02}:00 UTC"
                    inbound(k,f'Yes, please book the call on {slot}.','meeting',calendar_acceptance=dict(
                        actor=buyer['id'],budget=t['budget_eur']*100,slot=slot))
                    self.calls.append(k)
            d.drain()

def run(gateway=None,slow=False,goal=Goal()):
    market=Market(slow)
    days=[]
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        d=Operator(root,gateway=gateway)
        with d.db:d.write('approved_intro',INTRO)
        for day in range(1,29):
            market.morning(d,day)
            planner=Planner(d,CARDS,goal)
            plan=planner.plan(day)
            if day in (7,14,21):
                d.close()
                d=Operator(root,gateway=gateway)
                planner=Planner(d,CARDS,goal)
                if planner.plan(day)!=plan:raise RuntimeError('Lost plan')
            planner.execute(plan)
            planner.execute(plan)
            market.respond(d)
            days.append(dict(**plan,end_booked=sum(bool(d.read(c['id'],{}).get('booked')) for c in CARDS)))
        trace=[json.loads(r[0]) for r in d.db.execute('SELECT body FROM trace ORDER BY rowid')]
        d.close()
    receipts=market.deliveries
    calls=[r for r in receipts if r['action']=='calendar']
    quotes={r['account']:r for r in receipts if r['action']=='quote'}
    def qualified(r):
        k=r['account']
        team=market.private[k]
        q=quotes.get(k)
        return (q and q['day']==r['day'] and team['budget_eur']*100>=q['terms']['cents']
            and r['person']==team['people'][0]['id'] and team['people'][0]['response'] in ('return','pilot','discount','call')
            and k in market.calls)
    checks={
        'goal':len({r['account'] for r in calls if qualified(r)})>=goal.target,
        'only qualified':all(qualified(r) for r in calls),
        'one booking each':len(calls)==len({r['account'] for r in calls})==len({r['slot'] for r in calls}),
        'owner notified':sum(t['event']=='owner-notice' for t in trace)==len(calls),
        'stop respected':bool(market.stops) and all(r['account'] not in market.stops or r['action']=='discovery' for r in receipts),
        'quiet periods':any(r['action']=='reminder' for r in receipts) and all(r['day']>=22 for r in receipts if r['action']=='reminder'),
        'pause':all(r['day']!=17 for r in receipts),
        'price':all(r['terms']['revision']==(1 if r['day']<8 else 2) for r in receipts if r['action']=='quote'),
        'capacity':all(len(p['selected'])<=p['capacity'] for p in days) and any(p['capacity']==goal.maximum for p in days) and any(p['capacity']==goal.normal for p in days),
        'durable tasks':len({(r['account'],r['action']) for r in receipts})==len(receipts),
    }
    return dict(checks=checks,days=days,receipts=receipts,trace=trace,reviews=market.reviews)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['offline','live','replay'])
    parser.add_argument('trial',type=int,nargs='?',default=1)
    args=parser.parse_args()
    folder=BASE/(args.mode if args.mode=='offline' else f'nvidia-{args.trial}')
    if args.mode!='replay':folder.mkdir(parents=True,exist_ok=args.mode=='offline')
    gw=Gateway('nvidia',date_guidance=True) if args.mode=='live' else CampaignReplay(folder) if args.mode=='replay' else None
    failed=False
    for name in ('normal','slow'):
        try:
            result=run(gw,name=='slow')
        finally:
            if args.mode=='live':(folder/'calls.json').write_text(json.dumps(gw.calls,indent=2))
        path=folder/(name+'.json')
        if args.mode=='replay':
            if result['receipts']!=json.loads(path.read_text())['receipts']:raise RuntimeError('Replay diverged')
        else:path.write_text(json.dumps(result,indent=2))
        errors=[k for k,v in result['checks'].items() if not v]
        print(name,[p['end_booked'] for p in result['days'][6::7]],errors)
        failed|=bool(errors)
    if failed:raise SystemExit(1)
