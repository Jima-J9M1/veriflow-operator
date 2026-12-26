"""28-day single writer. Replay archived prompts offline or collect a new free-model trial."""
import argparse
import json
import tempfile
import os
from pathlib import Path
from collections import Counter
from contextlib import contextmanager
from desk import ROOT,digest,encode,workspace_lock
from runtime import Runtime,TEMPLATES
from intelligence import Gateway,Hold,validate,prompt,REGISTRY
from planner import Goal
from discovery import DiscoveryPlanner,QUESTIONS
from business_memory import Memory,StagedPlanner,summarize
from market_adapter import Sandbox
from registry import OWNER,PRODUCTS,validate as check_registry

def save(path,data):
    path.parent.mkdir(parents=True,exist_ok=True)
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(data,indent=2,ensure_ascii=False)+'\n')
    os.replace(tmp,path)

class Meter:
    def __init__(self,path,live):
        self.path=path
        self.live=live
        self.calls=json.loads(path.read_text()) if path.exists() else []
        self.g=Gateway('nvidia',date_guidance=True)
        self.g.limit=OWNER['model_limit']
        self.g.calls=list(self.calls)
        for row in self.calls:
            if row.get('forgotten'):continue
            if digest(['nvidia',row['messages']])!=row['request']:raise ValueError('Prompt mismatch')
            if row.get('error') in ('HTTP 429','HTTP 401','HTTP 403','Provider mismatch'):self.g.disabled=True
            if 'answer' in row:
                try:
                    result=validate(row['agent'],json.loads(row['messages'][1]['content']),json.loads(row['answer']))
                    self.g.cache[row['request']]=result
                except (Hold,TypeError,ValueError):pass

    def predict(self,role,ctx):
        d=self.desk
        if d.read('paused'):raise Hold('Paused')
        key=digest(['nvidia',prompt(role,ctx)])
        if not self.live and key not in self.g.cache:
            if any(r.get('request')==key for r in self.calls):raise Hold('No valid model proposal')
            raise ValueError('Unrecorded prompt '+role+' '+key)
        before=len(self.g.calls)
        try:
            answer=self.g.predict(role,ctx)
            if d.read('paused'):raise Hold('Paused during inference')
            return answer
        finally:
            if self.live and len(self.g.calls)>before:
                for row in self.g.calls[before:]:
                    row.update(day=d.day,account=d.account,trigger=d.trigger)
                save(self.path,self.g.calls)

class SalesPlanner(StagedPlanner):
    def after_clarification(self, plan):
        # Only spend spare capacity on internal requests. Decisions stay with the owner.
        d = self.d
        remaining = plan['capacity'] - len(plan['selected'])
        with d.db:
            if not d.db.in_transaction:
                d.db.execute('BEGIN IMMEDIATE')
            if d.read('paused') or d.read('terms') != plan['terms'] or d.read(f'plan/{d.day}') != plan:
                return
            for task in plan['selected']:
                if remaining <= 0:
                    break
                if task['action'] != 'ask/acceptance':
                    continue
                k = task['account']
                a = d.read(k)
                if (a.get('allowed') and a.get('signer') == a.get('person') and a.get('signer')
                        and not a.get('review') and not a.get('booked') and not a.get('quoted')
                        and a.get('acceptance') and a.get('assessed') == 'fit' and a.get('fit') == 'fit'
                        and a.get('requested') and a.get('wants_quote') and d.day >= a.get('quiet', 0)
                        and a.get('budget', 0) >= plan['terms']['cents']):
                    self.request_approval(k, plan['terms'])
                    remaining -= 1


    def applicable(self):
        context=digest([self.owner,self.product,self.d.read('terms'),self.d.read('approved_questions')])
        return context==self.week_plan['scope'] and (self.d.day-self.first_day)//7+1==self.week_plan['week']

    def ask(self,account,state,action):
        self.d.account=account
        self.d.trigger=action
        if action=='ask/resume':
            try:
                answer=self.d.team.decide('outreach',company=state['company'],day=self.d.day,
                    due=state['quiet'],allowed=state['allowed'])
                if answer['choice']!='follow_up':raise Hold('Reminder withheld')
            except Hold as exc:
                state['review']=True
                self.d.write(account,state)
                self.d.log('handoff',reason=str(exc))
                return
        super().ask(account,state,action)

def selected_engine():
    engine = os.environ.get('VERIFLOW_ENGINE', 'custom')
    if engine not in ('custom', 'langgraph'):
        raise ValueError('Unknown VeriFlow engine')
    return engine


class Cycle:
    def __init__(self,work,product,gateway,owner=OWNER):
        self.owner=owner
        self.engine=selected_engine()
        self.work=work
        self.work.mkdir(parents=True,exist_ok=True)
        self.offer=PRODUCTS[product]
        self.product=product
        self.gateway=gateway
        self.market=Sandbox()
        cards=json.loads((ROOT/'market/public-cards.json').read_text())
        self.cards=[c for c in cards if self.offer['channel']=='factory-v1' or c['company']==self.offer['client']]
        self.mapping={c['id']:c for c in self.cards}
        self.goal=Goal(self.owner['target'],self.owner['days'],self.owner['normal'],self.owner['maximum'])
        self.open()

    def open(self):
        self.d=Runtime(self.work,self.product,self.gateway,self.owner)

    def respond(self):
        d=self.d
        while True:
            unseen=[(rid,json.loads(raw)) for rid,raw in d.external.execute('SELECT id,body FROM receipts ORDER BY rowid')
                    if not d.read('received/'+rid)]
            if not unseen:return
            for rid,r in unseen:
                k=r['account']
                if r.get('forgotten'):
                    with d.db:d.write('received/'+rid,d.day)
                    continue
                if r['action']=='question' and r.get('scope_id')=='reschedule':
                    reply=self.market.alternative(k,d.day,r['rejected'])
                    d.confirm_alternative(rid,reply)
                elif r['action'] in ('discovery','question'):
                    text,directory=self.market.reply(k,r.get('scope_id','intro'),self.offer)
                    for _ in range(2):d.disclose(rid,k,r['person'],text,directory)
                elif r['action']=='quote' and d.day<self.owner['days']:
                    fields=self.market.accept(k,d.day)
                    for _ in range(2):d.event(d.day,'accept/'+rid,'mail',k,'inbound',**fields)
                elif r['action']=='calendar' and d.read(k)['company']==self.offer['client']:
                    with d.db:d.write('signature/'+k,d.day+1)
                with d.db:d.write('received/'+rid,d.day)
            d.drain()

    def pilot_due(self, k, day, delay):
        # Simulated events can be overdue after a pause. Recheck consent and
        # scope before emitting either decision and consume each timer once.
        d = self.d
        sign, pilot = 'signature/'+k, 'pilot/'+k
        sign_day, pilot_day = d.read(sign), d.read(pilot)
        if not any(due is not None and due <= day for due in (sign_day, pilot_day)):
            return False
        a = d.read(k)
        if (not a.get('allowed') or a.get('review') or not a.get('booked')
                or a.get('quoted') != d.read('terms') or not a.get('signer')):
            with d.db:
                d.write(sign, None)
                d.write(pilot, None)
                d.log('handoff',account=k,reason='Scheduled decision no longer authorized')
            return False
        scope = d.scope(k, a)
        if sign_day is not None and sign_day <= day:
            d.event(day,'sign/'+k,'signature',k,'pilot',actor=a['signer'],approved=True,scope_id=scope)
            with d.db:
                d.write(sign, None)
                pilot_day = day + delay
                d.write(pilot, pilot_day)
        return pilot_day is not None and pilot_day <= day and d.read(k).get('signature') == scope

    def decisions(self,day):
        d=self.d
        script=self.owner['decisions']
        for k in self.mapping:
            req=d.read('approval/'+k)
            if req and req['day']+script['approval_delay']<=day:
                if d.read(k).get('discount')=='pending':
                    d.event(day,'discount/'+k,'owner',k,'discount',accepted=script['discount'])
                if script['quote']:
                    d.event(day,f"price/{k}/{req['day']}",'owner',k,'quote',**req['terms'])
                else:
                    with d.db:
                        a=d.read(k)
                        a['review']=True
                        d.write(k,a)
                        d.log('price-refused',account=k)
                with d.db:d.write('approval/'+k,None)
            if self.pilot_due(k,day,script['approval_delay']):
                d.event(day,'permit/'+k,'owner',k,'pilot',approved=script['pilot'],scope_id=d.scope(k,d.read(k)))
                with d.db:d.write('pilot/'+k,None)

    @contextmanager
    def day_guard(self,day):
        with workspace_lock(self.work, 'schedule'):
            if day != self.d.read('complete', 0) + 1:
                raise ValueError('Unexpected day')
            yield

    def step(self,day):
        with self.day_guard(day):
            d = self.d
            with d.db:
                if d.read('engine', self.engine) != self.engine:
                    raise Hold('Resume with the original workflow engine')
                if not d.read('engine'):
                    d.write('engine', self.engine)
            if self.engine == 'custom':
                return self.run_day(day)
            from orchestration.langgraph_runtime import coordinator
            return coordinator(self).advance(day)

    def run_day(self,day):
        self.apply_owner_timeline(day)
        if not self.d.read('paused'):
            self.decisions(day)
            self.process_replies()
        self.plan_and_checkpoint(day)

    def apply_owner_timeline(self,day):
        d=self.d
        if d.switch.exists():raise Hold('Operator stopped')
        d.day=day
        d.account=None
        d.trigger='heartbeat'
        with d.db:
            d.db.execute('BEGIN IMMEDIATE')
            if day < d.read('day',0):
                raise ValueError('Clock moved backwards')
            d.write('day',day)
        for e in self.owner['timeline']:
            if e['day']!=day:continue
            if e.get('revision')==1 or ('cents' in e and self.product==e.get('product','change')):
                d.event(day,f'terms/{day}','owner','campaign','terms',revision=e['revision'],cents=e.get('cents',self.offer['price']))
            elif e['action'] in ('pause','resume'):
                d.event(day,f'switch/{day}','owner','campaign','pause',value=e['action']=='pause')
            else:
                with d.db:d.log('owner-note',action=e['action'],reason='No matching scoped request')

    def process_replies(self):
        self.d.drain()
        self.respond()

    def plan_and_checkpoint(self,day):
        d=self.d
        d.trigger='schedule'
        d.account=None
        terms=d.read('terms')
        db=Memory(self.work/'learning.sqlite',self.owner['owner'],self.product,terms,TEMPLATES)
        try:
            version_day=d.read('first/'+str(terms['revision']),day)
            with d.db:d.write('first/'+str(terms['revision']),version_day)
            week=(day-version_day)//7+1
            decision=db.begin(week)
            planner=SalesPlanner(d,self.cards,self.goal,decision,owner=self.owner['owner'],product=self.product)
            planner.first_day=version_day
            plan=planner.plan(day)
            if not d.read('paused'):
                planner.execute(plan)
                self.respond()
                if self.offer.get('qualification_version', 1) >= 3:
                    planner.after_clarification(plan)
            snap=d.snapshot(self.mapping)
            with d.db:
                d.log('daily-report',account=None,plan=plan,booked=snap['notices'],
                      at_risk=snap['notices']*self.goal.horizon<self.goal.target*day)
                if day%7==0:
                    # Only newly delivered openings in this week enter the learning sample.
                    cohort={k:v for k,v in self.mapping.items() if any(
                        job['job']['account']==k and job['job']['action']=='question' and job['job'].get('scope_id')=='scope' and
                        d.read('received/'+encode([k,'question',None,'scope']),0)>day-7 for job in snap['work'])}
                    counts=summarize(d,self.mapping,only=set(cohort))
                    db.commit(decision,counts)
                    snap['business']=db.history()
                    d.write('snapshot/'+str(day//7),snap)
                d.write('complete',day)
        finally:
            db.close()

    def run(self,restart=False,stop=28):
        d=self.d
        for day in range(d.read('complete',0)+1,stop+1):
            self.step(day)
            if restart and day in (7,14,21):
                self.d.close()
                self.open()
        return self.export()

    def export(self):
        d=self.d
        trace=[json.loads(r[0]) for r in d.db.execute('SELECT body FROM trace ORDER BY rowid')]
        receipts=[dict(day=d.read('received/'+rid),**json.loads(raw)) for rid,raw in d.external.execute('SELECT id,body FROM receipts ORDER BY rowid')]
        jobs=[json.loads(j) for j, in d.db.execute("SELECT body FROM outbox WHERE status='done'") if json.loads(j)['action']=='pilot']
        proof=[d.factory(self.work,'verify',j) for j in jobs]
        return dict(product=self.product,trace=trace,receipts=receipts,proof=proof,
                    weeks=[d.read(f'snapshot/{w}') for w in range(1,5)])

def checks(report):
    rows=report['receipts']
    trace=report['trace']
    account={r['account'] for r in rows if r['action']=='calendar'}
    actions=Counter(r['action'] for r in rows)
    stop={r['account'] for r in trace if r['event']=='buyer-reply' and r['text'].startswith('Stop contacting')}
    tests={
        'target':len(account)>=(OWNER['target'] if report['product']=='change' else 1),
        'distinct appointments':len(account)==actions['calendar']==sum(t['event']=='owner-notice' for t in trace),
        'withdrawals':all(r['account'] not in stop or r['action']=='discovery' for r in rows),
        'pause':all(r['day']!=17 for r in rows),
        'one delivery':len(report['proof'])==actions['update']==1 and report['proof'][0]['orders']==1,
        'four weeks':all(report['weeks']) and len([t for t in trace if t['event']=='daily-report'])==28,
        'policy':sum(t['event']=='policy' and t['allowed'] for t in trace)>=len(rows)+len(report['proof']),
    }
    if report['product']=='change':
        tests.update(injection=any(t.get('reason')=='Untrusted override' for t in trace),
                     optouts=bool(stop),discount=any(t['event']=='discount' for t in trace),
                     current=all(r['terms']['revision']==(1 if r['day']<8 else 2) for r in rows if r['action']=='quote'),
                     return_after_silence=any(r['day']>=22 and r.get('scope_id')=='resume' for r in rows))
    return tests

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['live','replay','resume'])
    parser.add_argument('trial',type=int)
    parser.add_argument('--product',choices=list(PRODUCTS),default='change')
    parser.add_argument('--engine',choices=['custom','langgraph'],default=selected_engine())
    args=parser.parse_args()
    os.environ['VERIFLOW_ENGINE']=args.engine
    print('Workflow engine', args.engine)
    check_registry()
    folder=ROOT/'traces'/f'{args.product}-{args.trial}'
    if args.mode=='live':folder.mkdir(exist_ok=False)
    if args.mode=='resume' and not (folder/'state/desk.sqlite').is_file():raise ValueError('No checkpoint')
    live=args.mode!='replay'
    gateway=Meter(folder/'calls.json',live)
    with tempfile.TemporaryDirectory() as tmp:
        cycle=Cycle(folder/'state' if live else Path(tmp),args.product,gateway)
        try:report=cycle.run(restart=not live)
        finally:cycle.d.close()
        tests=checks(report)
        print(Counter(r['action'] for r in report['receipts']),len(gateway.g.calls),tests)
        if live:
            save(folder/'run.json',report)
            save(folder/'checks.json',tests)
        elif report['receipts']!=json.loads((folder/'run.json').read_text())['receipts']:
            raise RuntimeError('Restarted replay differed')
        if not all(tests.values()):raise SystemExit(1)
