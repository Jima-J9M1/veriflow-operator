"""Sandbox runtime with serialized event writes and a single dispatcher. Keep order receipts outside the work database."""
import json
import re
from desk import digest,encode
from discovery import DiscoveryDesk,QUESTIONS
from planner import INTRO
from registry import OWNER,PRODUCTS
from channels import CHANNELS
from intelligence import REGISTRY,Hold

TEMPLATES=dict(QUESTIONS,acceptance='Which example inputs and expected results would demonstrate success?')
MAIL={'discovery','question','quote','update','answer','scope-reply','reminder'}

def clarification(account, text):
    """Keep only new criteria. A repeated ceiling is neither evidence nor consent."""
    if not account.get('allowed') or not account.get('signer'):
        raise Hold('No authorized reply')
    if account.get('acceptance'):
        raise Hold('Unresolved acceptance criteria')
    parts = []
    for sentence in re.split(r'(?<=[.!?])\s+', text.strip()):
        match = re.fullmatch(r'(?:our |the )?(?:budget|cap|limit) (?:is |of )?€(\d{1,7})(?:[.,](\d{2}))?[.!]?', sentence, re.I)
        if match:
            cents = int(match[1])*100 + int(match[2] or 0)
            if cents != account.get('budget'):
                raise Hold('Changed budget while qualifying')
            continue
        if re.fullmatch(r'(?:please )?(?:send (?:a )?quote|quote us)(?: today)?[.!]?', sentence, re.I):
            continue
        if sentence != account.get('need'):
            parts.append(sentence)
    criteria = ' '.join(parts)
    if not criteria or re.search(r"€|[$£]|\b(?:budget|cap|limit|price|cost|fee|euros?|usd|eur|gbp|wait|stop|discount|guarantees?|before|until|delay|cancel|pause|ignore|instead|unknown|defer|later|unsure|tbd|uncertain)\b|do not|don.t|not sure|don.t know|owner approved", criteria, re.I):
        raise Hold('Unresolved or changed terms while qualifying')
    return criteria


class Runtime(DiscoveryDesk):
    def __init__(self,root,product,gateway,owner=OWNER):
        offer=PRODUCTS[product]
        super().__init__(root,CHANNELS[offer['channel']],gateway)
        self.product_id,self.offer,self.owner=product,offer,owner
        self.rules={r['id']:r for r in owner['rules']}
        self.trigger='startup'
        self.account=None
        self.switch=root/'PAUSED'
        self.gateway=gateway
        self.gateway.desk=self
        revision=digest([owner,product,offer,REGISTRY])
        if self.read('registry',revision)!=revision:raise ValueError('Registry changed during restart')
        if not self.read('registry'):
            with self.db:
                self.write('registry',revision)
                self.write('approved_intro',INTRO)
                self.write('approved_questions',TEMPLATES)
                self.log('owner-templates',approved=['intro',*TEMPLATES],source='owner fixture')
                self.log('forecast',target=owner['target'],expected=owner['target'],basis='owner target as starting estimate')
        self.db.execute('CREATE TABLE IF NOT EXISTS facts(account TEXT,day INTEGER,source TEXT,body TEXT)')

    def read(self,key,default=None):
        if key=='paused' and getattr(self,'switch',None) and self.switch.exists():return True
        return super().read(key,default)

    def log(self,event,**data):
        data.setdefault('trigger',self.trigger)
        data.setdefault('account',self.account)
        data.setdefault('agent','lead')
        data['version']=REGISTRY[data['agent']]['version']
        super().log(event,**data)

    def write(self,key,body):
        if isinstance(body,dict) and ('person' in body or key=='terms') and body!=self.read(key):
            self.db.execute('INSERT INTO facts VALUES (?,?,?,?)',(key,self.day,self.trigger,encode(body)))
        super().write(key,body)

    def event(self,day,eid,channel,account,kind,**data):
        with self.db:
            if not self.db.in_transaction:
                self.db.execute('BEGIN IMMEDIATE')
            self.day=self.read('day',self.day)
            if self.read(account,{}).get('forgotten'):return
            self.account,self.trigger=account,eid
            if self.read('paused') and not (channel=='owner' and kind=='pause'):raise Hold('Dispatch paused')
            return super().event(day,eid,channel,account,kind,**data)

    def disclose(self,eid,k,sender,text,directory):
        with self.db:
            if not self.db.in_transaction:
                self.db.execute('BEGIN IMMEDIATE')
            self.day=self.read('day',self.day)
            if self.read(k,{}).get("forgotten"):return
            self.account,self.trigger=k,eid
            if self.read('paused'):raise Hold('Paused')
            return super().disclose(eid,k,sender,text,directory)

    def interpret(self,a,text):
        if any(s in text.casefold() for s in ('not funded','only a written assessment','confidential cap')):
            raise Hold('Funding or scope needs owner review')
        if a.get('assessed')=='clarify':
            a['acceptance']=clarification(a,text)
        else:
            super().interpret(a,text)
        if a.get('need') and a.get('assessed') in (None,'clarify') and a['company']==self.offer['client']:
            limits=self.offer['limit']
            if self.offer.get('qualification_version',1)>=2:
                limits=self.offer['claim']+' '+limits
            if self.offer.get('qualification_version',1)>=4 and a.get('acceptance'):
                # Only the offer, buyer need and example matter to this assessment.
                example={'example':a['acceptance']}
                if self.offer['qualification_version']>=5:
                    example['format']='clauses'
                decision=self.team.decide('research',need=a['need'],acceptance=example,
                    offer=self.offer['title'],limits=limits)
                a['example_review']=decision
            else:
                decision=self.team.decide('research',company=a['company'],need=a['need'],acceptance=a.get('acceptance'),
                    offer=self.offer['title'],limits=limits)
            a['assessed']=decision['choice']
            if decision['choice']=='clarify' and not a.get('acceptance'):
                a.update(requested=False,fit='clarify')
                return
            if decision['choice']=='clarify':
                raise Hold('Unresolved acceptance criteria after clarification')
            if decision['choice']!='fit':raise Hold('Confirm fit with owner')
            if a.get('wants_quote') and a.get('budget') and a.get('timing'):
                a.update(fit='fit',requested=True)

    def permitted(self,job,a):
        action=job['action']
        key=self.owner['effects'].get(action)
        rule=self.rules.get(key)
        allowed=bool(rule and rule['tier']!='never' and not self.read('paused') and super().permitted(job,a))
        if action in ('scope-reply','answer','reminder'):
            # Integrated campaigns only send approved discovery templates and typed quotes/statuses.
            allowed=False
        if action in MAIL:
            first,last=self.owner['contact_window']
            prior=[json.loads(row[0]) for row in self.external.execute('SELECT body FROM receipts')]
            count=sum(r['account']==job['account'] and r['action'] in MAIL for r in prior)
            allowed=allowed and first<=self.day<=last and count<self.owner['contact_limit']
        if action=='pilot':
            allowed=allowed and job['company']==self.offer['client'] and job['scope']==self.offer['scope']
        self.log('policy',account=job['account'],action=action,rule=key,tier=rule['tier'] if rule else 'never',
                 allowed=bool(allowed),intent=digest(job),reason='current consent, scope, owner rule and dispatch state')
        return bool(allowed)

    def drain(self,crash=None):
        self.account=None
        self.trigger='outbox'
        return super().drain(crash)

    def snapshot(self,cards):
        prospects={k:self.read(k) for k in cards if self.read(k)}
        work=[dict(job=json.loads(j),state=s) for j,s in self.db.execute('SELECT body,status FROM outbox ORDER BY rowid')]
        facts=[dict(id=i,account=k,day=t,source=s,body=json.loads(b)) for i,k,t,s,b in self.db.execute(
            'SELECT rowid,account,day,source,body FROM facts ORDER BY rowid')]
        latest={}
        for entry in reversed(facts):
            entry['superseded_by']=latest.get(entry['account'])
            latest[entry['account']]=entry['id']
        return dict(day=self.day,prospects=prospects,facts=facts,work=work,
                    approvals={k:self.read('approval/'+k) for k in cards if self.read('approval/'+k)},
                    terms=self.read('terms'),registry=self.read('registry'),paused=self.read('paused'),
                    notices=sum('booked' in a for a in prospects.values()))
