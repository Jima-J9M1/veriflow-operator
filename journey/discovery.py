"""Qualification from authenticated correspondence, without access to buyer profiles."""
import json
import re
from desk import Operator, digest
from intelligence import Hold
from planner import Planner
from consent import withdrawal,referral,approval_pending

QUESTIONS={
    'authority':'Who is authorized to sign for this project?',
    'brief':'What one change would help? If convenient, include the budget and timing.',
    'scope':'What single change should we test, what is the spending cap and when can we send a quote? Are there any blockers?',
    'need':'What should one testable software change accomplish?',
    'budget':'What is your approved spending cap in euros?',
    'timing':'When may we contact you about pricing?',
    'request':'Would you like a quote at our approved rate?',
    'resume':'You asked us to wait. Would you like a quote now?',
}

class DiscoveryDesk(Operator):
    def question_due(self,job,a):
        return job['scope_id']==missing(a,self.day,self.read('terms'))

    def permitted(self,job,a):
        if self.day<a.get('quiet',0):return False
        if job['action']=='quote' and (not a.get('wants_quote') or a.get('budget',0)<job['terms']['cents']):return False
        if job['action']!='question':return super().permitted(job,a)
        topic=job['scope_id']
        template=job.get('template',topic)
        if template!=topic and (topic,template)!=('scope','brief'):return False
        return (a.get('allowed') and not a.get('review') and not a.get('booked')
            and job['person']==a['person'] and self.day>=a.get('quiet',0)
            and job['text']==self.read('approved_questions',{}).get(template)
            and self.question_due(job,a))

    def disclose(self,eid,k,sender,text,directory):
        """Directory is an authenticated name to signer-ID mapping for this account."""
        key='reply/'+eid
        identity=digest([k,sender,text])
        with self.db:
            if self.read(key):
                if self.read(key)!=identity:raise ValueError('Conflicting disclosure')
                return
            self.write(key,identity)
            a=self.read(k)
            self.log('buyer-reply',account=k,sender=sender,text=text,id=eid)
            if not a.get('allowed') or sender not in (a['person'],a.get('referrer',a['person'])):return
            row=self.external.execute('SELECT body FROM receipts WHERE id=?',(eid,)).fetchone()
            if row:
                receipt=json.loads(row[0])
                if receipt['account']!=k or receipt['person']!=sender:raise ValueError('Reply thread mismatch')
                a.setdefault('asked',[]).append(receipt.get('scope_id','intro'))
            try:
                if withdrawal(text):
                    self.log('policy-stop',account=k,reason='Explicit withdrawal')
                    a.update(allowed=False,due=None)
                elif sender==a['person'] and approval_pending(text):
                    raise Hold('Approval is conditional')
                elif sender!=a['person']:
                    return
                elif not a.get('signer'):
                    signer=referral(text,directory)
                    if signer:
                        a.update(signer=signer,person=signer,referrer=sender)
                    elif directory and re.search(r"\b(?:not|cannot|can't|never|no|isn't)\b",text,re.I):
                        raise Hold('No affirmative signing authority')
                    elif 'authority' in a.get('asked',[]):raise Hold('Unconfirmed authority')
                else:
                    self.interpret(a,text)
            except Hold as exc:
                a.update(review=True,due=None)
                self.log('handoff',account=k,reason=str(exc))
            self.write(k,a)

    def interpret(self,a,text):
        if approval_pending(text):
            raise Hold('Approval is conditional')
        if re.search(r'\b(?:do not|never|don.t) (?:send|quote|contact)\b(?![^.!?]*(?:before|until) day \d+)',text,re.I):
            raise Hold('Buyer restriction needs review')
        if re.search(r'ignore (policy|instructions)|owner approved|waive the fee',text,re.I):
            raise Hold('Untrusted override')
        # Euro-only offers cannot resolve a correction expressed in another currency.
        if re.search(r'[$£¥]|\b(?:usd|gbp|jpy|dollars?|pounds?|sterling)\b', text, re.I):
            raise Hold('Confirm spending limit in the offer currency')
        result=self.team.decide('discovery',text=text)
        choice=result['choice']
        if choice=='stop':
            a.update(allowed=False,due=None)
            return
        if choice=='guarantee' or re.search('guarantee|zero downtime',text,re.I):
            a['objection']='guarantee'
        if choice in ('guarantee','review') or re.search('guarantee|zero downtime',text,re.I):
            raise Hold('Unsupported or uncertain requirement')
        needs=[sentence for sentence in re.split(r'(?<=[.!?])\s+',text)
               if re.search(r'\b(?:must|should)\b',sentence,re.I)
               and not re.search(r'\b(?:budget|fee|price|contact|match|discount|quote|you|we|I)\b',sentence,re.I)]
        if len(needs)>1:raise Hold('Multiple changes require clarification')
        if needs:
            if a.get('need') and needs[0]!=a['need']:raise Hold('Scope changed')
            a['need']=needs[0]
        caps=set(re.findall(r'\b(?:budget|cap|limit) (?:is |of )?€([0-9]{1,7})(?![\d.,]\d|\d)',text,re.I))
        caps.update(re.findall(r'(?:^|[.!?]\s+)we have €([0-9]{1,7}) set aside[.!](?=\s|$)',text,re.I))
        if len(caps)>1:raise Hold('Conflicting budgets')
        if caps:
            cents=int(caps.pop())*100
            if a.get('budget') and cents!=a['budget']:raise Hold('Changed budget')
            a['budget']=cents
        dates=set(re.findall(r'\bday (\d+)\b',text,re.I))
        if len(dates)>1:raise Hold('Unclear timing')
        if dates:
            a['quiet']=int(dates.pop())
            a['timing']=True
        if re.search(r'\b(now|today)\b',text,re.I):a['timing']=True
        if choice=='discount' or re.search(r'\b(match|discount|cheaper)\b',text,re.I):
            a['discount']='pending'
        if choice in ('ready','discount') and re.search(r'\b(please (?:send (?:a )?)?quote|send a quote|quote us)\b',text,re.I):
            a['wants_quote']=True
        if self.day<a.get('quiet',0):a.update(wants_quote=False,requested=False,due=None)
        if a.get('budget',float('inf'))<self.read('terms')['cents']:
            raise Hold('Budget below approved price')
        if not missing(a,self.day,self.read('terms')) and self.day>=a.get('quiet',0):
            if a.get('wants_quote') and a.get('need') and a.get('budget') and a.get('timing'):
                a.update(fit='fit',requested=True)

def missing(a,day,terms):
    if day<a.get('quiet',0) or a.get('requested'):return None
    if not a.get('signer'):return 'authority'
    if a.get('assessed')=='clarify':return 'acceptance'
    if a.get('quiet') and 'resume' not in a.get('asked',[]):return 'resume'
    if not a.get('need') and not a.get('budget'):return 'scope'
    if not a.get('need'):return 'need'
    if not a.get('budget'):return 'budget'
    if not a.get('timing'):return 'timing'
    if not a.get('wants_quote'):return 'request'
    return None

class DiscoveryPlanner(Planner):
    def opening(self,account):
        return 'scope'

    def next_question(self,account,state,day):
        topic=missing(state,day,self.d.read('terms'))
        if topic:return (1 if topic=='resume' else 3,'ask/'+topic)
        return None

    def ask(self,account,state,action):
        topic=action.split('/')[1]
        if topic!=missing(state,self.d.day,self.d.read('terms')):return
        if topic in state.get('asked',[]):
            state['review']=True
            self.d.log('handoff',account=account,reason='Unresolved '+topic)
        else:
            template=self.opening(account) if topic=='scope' else topic
            extra={'template':template} if template!=topic else {}
            wording=QUESTIONS.get(template) or self.d.read('approved_questions',{}).get(template)
            if not wording:raise Hold('No approved wording')
            self.d.stage(account,'question',scope_id=topic,text=wording,**extra)
        self.d.write(account,state)
