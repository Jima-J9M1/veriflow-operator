"""Workspace-only projections of actual operator inputs and observed outputs."""
from runtime import Runtime, MAIL
import json

class ObservedRuntime(Runtime):
    def __init__(self,*args):
        self.operations=[]
        self.job=None
        super().__init__(*args)

    def observe(self,unit,title,inputs,outputs,account=None,state='done'):
        self.operations.append(dict(seq=len(self.operations)+1,day=self.day,unit=unit,
                                    account=account,title=title,state=state,input=inputs,output=outputs))

    def write(self,key,body):
        super().write(key,body)
        if key.startswith('plan/'):
            self.observe('lead','Prioritize today’s work',
                dict(goal=body['goal'],booked=body['booked'],terms=body['terms'],queue=body['queue']),
                dict(capacity=body['capacity'],selected=body['selected'],gap=body['gap']))
        elif key.startswith('snapshot/'):
            self.observe('memory','Save weekly checkpoint',
                dict(week=key.split('/')[-1],prospects=len(body['prospects']),jobs=len(body['work'])),
                dict(saved=key,bookings=body['notices']))

    def permitted(self,job,a):
        self.job=job
        self.check=dict(job=job,consent=a.get('allowed'),review=a.get('review',False),
                        terms=self.read('terms'),paused=self.read('paused'))
        if job['action'] in MAIL:
            self.check.update(message_limit=self.owner['contact_limit'],already_sent=sum(
                r['account']==job['account'] and r['action'] in MAIL
                for r in map(json.loads,(row[0] for row in self.external.execute('SELECT body FROM receipts')))))
        return super().permitted(job,a)

    def disclose(self,eid,k,sender,text,directory):
        # A replay of the same disclosure is ignored by the underlying runtime.
        fresh=not self.read('reply/'+eid)
        super().disclose(eid,k,sender,text,directory)
        if fresh:
            a=self.read(k)
            self.observe('memory','Update buyer record',dict(sender=sender,reply=text),
                {key:a[key] for key in ('signer','need','budget','quiet','allowed','review','fit','requested') if key in a},k)

    def log(self,event,**data):
        super().log(event,**data)
        k=data.get('account',self.account)
        action=data.get('action')
        if event=='intent':
            raw=self.db.execute('SELECT body FROM outbox ORDER BY rowid DESC LIMIT 1').fetchone()
            self.observe('memory','Queue '+action,json.loads(raw[0]),dict(status='pending'),k)
        elif event=='policy':
            allowed=data['allowed']
            self.observe('policy',('Allow ' if allowed else 'Block ')+action,
                dict(self.check,rule=data['rule'],tier=data['tier']),
                dict(allowed=allowed,checks=data['reason']),k,'done' if allowed else 'blocked')
        elif event in ('confirmed','reconciled'):
            unit={'calendar':'calendar','pilot':'factory'}.get(action,'mail')
            self.observe(unit,action.capitalize()+' '+event,self.job,data['receipt'],k)
        elif event=='buyer-reply':
            self.observe('inbox','Receive buyer reply',dict(sender=data['sender'],text=data['text']),
                         dict(thread=data['id'],account=k),k)
        elif event=='meeting':
            self.observe('conversation','Verify calendar acceptance',data['fields'],dict(routed_to='Meeting eligibility check'),k)
        elif event=='proposal':
            self.observe(data['agent'],'Propose '+data['answer']['choice'].replace('_',' '),
                data['context'],data['answer'],k)
        elif event=='memory-choice':
            self.observe('memory','Select an approved question',dict(segment=data['segment'],week=data['week']),
                         dict(template=data['template'],reason=data['reason']),k)
        elif event=='approval-request':
            self.observe('lead','Request a quote decision',data['terms'],dict(sent_to=self.owner['owner']),k)
        elif event=='owner-notice':
            self.observe('calendar','Notify owner',dict(slot=data['slot']),dict(notified=self.owner['owner']),k)
        elif event=='duplicate':
            self.observe('memory','Suppress duplicate',dict(event_id=data['id']),dict(ignored=True),k)
        elif event in ('handoff','blocked','policy-stop'):
            self.observe('lead' if event=='handoff' else 'policy',event.replace('-',' ').capitalize(),
                dict(trigger=self.trigger,action=action),dict(reason=data['reason']),k,'review' if event=='handoff' else 'blocked')
        elif event=='daily-report':
            self.observe('lead','Check booking progress',dict(booked=data['booked'],target=self.owner['target']),
                         dict(behind_pace=data['at_risk']))
