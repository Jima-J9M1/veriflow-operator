"""Deterministic, isolated owner sessions. No external model, mail or delivery calls."""
import json
import re
import tempfile
import secrets
from pathlib import Path
from desk import ROOT, digest, workspace_lock
from sales import Cycle, Meter, OWNER, PRODUCTS, selected_engine
from intelligence import Hold, prompt
from runtime import MAIL
from workspace_trace import ObservedRuntime

class Invalid(Exception):
    pass

def validate(config):
    if type(config)!=dict or set(config)!={'company','owner','product','price','target','limit','mode','audience'}:
        raise Invalid('Incomplete business profile.')
    for field in ('company','owner'):
        name=config[field]
        if type(name)!=str or not name.isprintable() or not 1<=len(name.strip())<=64:
            raise Invalid('Enter a short business and owner name.')
    if config['product'] not in ('change','review') or config['mode'] not in ('manual','list') or config['audience'] not in ('all','single'):
        raise Invalid('Unknown product, market or approval mode.')
    for field,limit in [('price',10000),('target',30),('limit',OWNER['contact_limit'])]:
        if type(config[field])!=int or not 1<=config[field]<=limit:
            raise Invalid('Invalid '+field+'.')
    if (config['product']=='review' or config['audience']=='single') and config['target']!=1:
        raise Invalid('Choose one booking for a single team.')

class Offline(Meter):
    def predict(self,role,ctx):
        d=self.desk
        try:
            answer,key,cached=self.lookup(role,ctx)
        except Hold as exc:
            d.observe('model','Hold prediction',dict(role=role,context=ctx),dict(reason=str(exc)),d.account,'review')
            raise
        d.observe('model','Read cached proposal' if cached else 'Parse sandbox confirmation',
                  dict(role=role,context=ctx),dict(answer=answer,cached=cached,external_calls=0),d.account)
        return answer,key,cached

    def lookup(self,role,ctx):
        # A changed price or booking day invalidates a cached model response.
        # Only parse the exact sandbox acknowledgement. Team.route still requires
        # the separate typed acceptance, verified signer, time and budget.
        key=digest(['nvidia',prompt(role,ctx)])
        if key in self.g.cache:return super().predict(role,ctx)
        text=ctx.get('text','')
        if role=='conversation' and re.fullmatch(r'Yes, book our call on Day [0-9]+ [0-9]{2}:00 UTC\.',text):
            self.desk.log('fixture-parser',reason='Exact sandbox booking reply')
            return dict(choice='book',day=None,evidence=text),key,False
        raise Hold('No cached proposal for this input')

class Campaign(Cycle):
    def __init__(self,path,config,answers):
        self.config=config
        self.answers=dict(answers)
        self.waiting=[]
        self.audit=[]
        product=config['product']
        terms=dict(day=1,action='approve terms',revision=1,cents=config['price']*100)
        owner=dict(OWNER,owner=config['owner'],target=config['target'],contact_limit=config['limit'],timeline=[terms])
        ledger='change-2' if product=='change' else 'review-1'
        super().__init__(path,product,Offline(ROOT/'traces'/ledger/'calls.json',False),owner)
        if config['audience']=='single':
            self.cards=[c for c in self.cards if c['company']==self.offer['client']]
            self.mapping={c['id']:c for c in self.cards}
        if product=='change':
            # This workspace only acknowledges a simulated order. No Week 2 process.
            self.d.factory=self.sandbox_order

    def open(self):
        self.d=ObservedRuntime(self.work,self.product,self.gateway,self.owner)

    def sandbox_order(self,root,op,job):
        key='sandbox-order/'+job['id']
        if op=='submit':
            with self.d.db:self.d.write(key,digest(job))
        return {'state':'live' if self.d.read(key)==digest(job) else 'absent','simulated':True}

    def decision_item(self,k,kind,day):
        d=self.d
        a=d.read(k)
        scope=self.offer['scope'] if kind=='pilot' else ''
        item=dict(account=k,company=a['company'],kind=kind,day=day,scope=scope,
                  price=self.config['price'],discount=a.get('discount')=='pending',
                  need=a.get('need'),budget=a.get('budget'),signer=a.get('signer'))
        if getattr(self,'session',None):
            # The same buyer and amount in another campaign must not reuse this approval.
            item['id']=digest([self.session,self.config,item,d.read('terms')])
        else:
            item['id']=digest([self.config,item])
        return item

    def request(self,k,kind,day):
        d=self.d
        a=d.read(k)
        item=self.decision_item(k,kind,day)
        if kind=='quote' and self.config['mode']=='list' and not item['discount']:
            approved=True
            source='List price approved at launch'
        elif item['id'] in self.answers:
            approved=self.answers.pop(item['id'])
            source='Owner review'
        else:
            d.observe('owner','Review '+kind,item,dict(awaiting=self.config['owner']),k,'waiting')
            self.waiting.append(item)
            return
        d.observe('owner',kind.capitalize()+(' approved' if approved else ' declined'),item,
                  dict(approved=approved,source=source),k,'done' if approved else 'declined')
        self.audit.append(dict(item,approved=approved,source=source))
        if kind=='pilot':
            d.event(day,'permit/'+k,'owner',k,'pilot',approved=approved,scope_id=d.scope(k,a))
            with d.db:d.write('pilot/'+k,None)
        else:
            if approved:
                if item['discount']:d.event(day,'discount/'+k,'owner',k,'discount',accepted=False)
                d.event(day,'price/'+k,'owner',k,'quote',**d.read('approval/'+k)['terms'])
            with d.db:
                if not approved:
                    d.write(k,dict(a,review=True))
                    d.log('price-refused',account=k,reason='Owner declined this quote')
                d.write('approval/'+k,None)

    def decisions(self,day):
        d=self.d
        for k in self.mapping:
            if self.pilot_due(k,day,1):self.request(k,'pilot',day)
            if d.read('approval/'+k):self.request(k,'quote',day)
        if self.waiting and self.engine=='custom':raise AwaitingOwner()

    def execute(self,emit=None):
        cursor=0
        first=self.d.read('complete',0)+1
        for day in range(first,29):
            try:self.step(day)
            except AwaitingOwner:pass
            if emit:
                emit(dict(day=day,operations=self.d.operations[cursor:],
                          companies={k:c['company'] for k,c in self.mapping.items()} if day==first else None))
                cursor=len(self.d.operations)
            if self.waiting:break
        if self.answers:raise Invalid('Decisions no longer match this campaign.')
        trace=[json.loads(row[0]) for row in self.d.db.execute('SELECT body FROM trace ORDER BY rowid')]
        receipts=[dict(json.loads(raw),day=self.d.read('received/'+rid)) for rid,raw in self.d.external.execute('SELECT id,body FROM receipts ORDER BY rowid')]
        booked=sum(r['action']=='calendar' for r in receipts)
        pilots=[e for e in trace if e['event']=='confirmed' and e['action']=='pilot']
        return dict(engine=self.engine,operations=self.d.operations,day=self.d.day,complete=not self.waiting,waiting=self.waiting,audit=self.audit,
                    contacted=len({r['account'] for r in receipts}),booked=booked,
                    messages=sum(r['action'] in MAIL for r in receipts),pilots=len(pilots),
                    teams=len(self.cards),receipts=receipts,companies={k:c['company'] for k,c in self.mapping.items()},
                    events=[e for e in trace if e['event'] in ('handoff','blocked','policy-stop','price-refused','confirmed','owner-notice','fixture-parser')],
                    daily=[dict(day=e['day'],booked=e['booked'],risk=e['at_risk']) for e in trace if e['event']=='daily-report'])

class AwaitingOwner(Exception):
    pass

def saved_campaign(root,session,config,decisions,emit):
    """One private directory per loopback campaign. Never replay completed days."""
    new=session is None
    if new:
        if decisions:raise Invalid('Start a campaign before submitting decisions.')
        session=secrets.token_hex(24)
    if not isinstance(session,str) or not re.fullmatch('[0-9a-f]{48}',session):
        raise Invalid('Invalid campaign identifier.')
    path=root/session
    if new:
        path.mkdir(mode=0o700,parents=True,exist_ok=False)
    elif not (path/'desk.sqlite').is_file() or not (path/'graph.sqlite').is_file():
        raise Invalid('Campaign unavailable. Start a new campaign.')
    with workspace_lock(path,'workspace'):
        if new:
            (path/'profile').write_text(digest(config))
        elif (path/'profile').read_text()!=digest(config):
            raise Invalid('Business profile changed. Start a new campaign.')
        c=Campaign(path,config,{})
        try:
            c.session=session
            snapshot=c.d.read('workspace/snapshot')
            if snapshot:
                old=snapshot['decisions']
                last=snapshot['result']
                if decisions==old:
                    if emit:emit(dict(day=last['day'],companies=last['companies'],operations=last['operations']))
                    return last
                if not old.items()<=decisions.items():
                    raise Invalid('A recorded decision cannot be changed.')
                pending={q['id'] for q in last['waiting']}
                fresh=decisions.keys()-old.keys()
                if not fresh or not fresh<=pending:
                    raise Invalid('Decision does not match this campaign.')
                c.answers={k:decisions[k] for k in fresh}
                c.audit=last['audit']
                c.d.operations=last['operations']
                if c.d.read('terms')!=snapshot['terms']:
                    raise Invalid('Terms changed. Review the campaign again.')
                for item in last['waiting']:
                    k,kind,day=item['account'],item['kind'],item['day']
                    state=c.d.read(k,{})
                    pending_quote=c.d.read('approval/'+k) or {}
                    current=(pending_quote.get('terms')==snapshot['terms'] if kind=='quote'
                             else (c.d.read('pilot/'+k) or day+1)<=day and state.get('signature')==c.d.scope(k,state))
                    if (not current or not state.get('allowed') or state.get('review')
                            or c.decision_item(k,kind,day)!=item):
                        raise Invalid('The pending approval changed. Start a new campaign.')
            elif not new:
                raise Invalid('Incomplete campaign. Start a new campaign.')
            def stream(frame):
                nonlocal emit
                if emit:
                    try:
                        emit(frame)
                    except (BrokenPipeError, ConnectionResetError):
                        # Finish only the authorized segment and persist the result.
                        # Repeating the same request then returns this snapshot.
                        emit=None
            result=c.execute(stream)
            result.update(session=session,checkpoint=c.d.read('complete',0))
            with c.d.db:
                c.d.write('workspace/snapshot',dict(decisions=decisions,terms=c.d.read('terms'),result=result))
            return result
        finally:
            c.d.close()


def campaign(payload,emit=None,*,session_root=None):
    if type(payload)!=dict:raise Invalid('Invalid request.')
    config=payload.get('config')
    validate(config)
    decisions=payload.get('decisions',{})
    if type(decisions)!=dict or len(decisions)>60 or any(type(v)!=bool for v in decisions.values()):
        raise Invalid('Invalid decisions.')
    session=payload.get('session')
    if session_root is not None and selected_engine()=='langgraph':
        return saved_campaign(session_root,session,config,decisions,emit)
    if session is not None:raise Invalid('Restart the LangGraph lab to resume this campaign.')
    with tempfile.TemporaryDirectory() as temp:
        c=Campaign(Path(temp),config,decisions)
        try:return c.execute(emit)
        finally:c.d.close()
