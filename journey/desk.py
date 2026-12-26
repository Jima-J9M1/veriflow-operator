"""Offline vertical slice. Caller is the trusted sandbox event router."""
from contextlib import closing, contextmanager
from pathlib import Path
import hashlib
import json
import os
import signal
import re
import sqlite3
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
PRODUCT = json.loads((ROOT/'market/products.json').read_text())['change']
SCOPE = json.loads((HERE/'scope.json').read_text())['v1']['request']
PROOF = json.loads((ROOT/PRODUCT['evidence']).read_text())
DIST = (ROOT/PRODUCT['evidence']).resolve().parents[2]/'dist'


def encode(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False)


def digest(value):
    return hashlib.sha256(encode(value).encode()).hexdigest()


def factory(root, op, payload):
    r = subprocess.run(['node', str(HERE/'factory.mjs'), str(DIST), str(root/'factory'), op],
                       input=encode(payload), text=True, stdout=subprocess.PIPE, timeout=25,
                       env={'HOME': str(root), 'PATH': os.environ['PATH'], 'NODE_NO_WARNINGS': '1'},
                       check=True)
    return json.loads(r.stdout)


def utc_slot(slot):
    """Canonical key for the local diary's day-number and UTC clock format."""
    match=re.fullmatch(r'day\s+(\d+)\s+(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\s+UTC',slot.strip(),re.I)
    if match:
        day,hour,minute=map(int,match.groups())
        return day,hour,minute


@contextmanager
def workspace_lock(root, name):
    """A local process lock independent of business transactions, released on crash."""
    with closing(sqlite3.connect(root / (name + '.lock.sqlite'), timeout=30)) as lock:
        lock.execute('BEGIN IMMEDIATE')
        yield


class Operator:
    def __init__(self, root, adapter=factory, gateway=None):
        from intelligence import Team
        self.offer=PRODUCT
        self.product_id="change"
        self.team=Team(self,gateway) if gateway else None
        self.factory=adapter
        self.root = root
        self.db = sqlite3.connect(root/'desk.sqlite')
        self.external = sqlite3.connect(root/'services.sqlite')
        self.external.execute('CREATE TABLE IF NOT EXISTS receipts(id TEXT PRIMARY KEY, body TEXT)')
        self.external.execute('CREATE TABLE IF NOT EXISTS diary(slot TEXT PRIMARY KEY, receipt TEXT UNIQUE)')
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, fingerprint TEXT);
        CREATE TABLE IF NOT EXISTS state(id TEXT PRIMARY KEY, body TEXT);
        CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY, body TEXT, status TEXT);
        CREATE TABLE IF NOT EXISTS trace(body TEXT);
        """)
        self.day = self.read('day', 0)

    def close(self):
        if getattr(self, 'graph_db', None) is not None:
            self.graph_db.close()
            self.graph_db = None
        self.db.close()
        self.external.close()

    def read(self, key, default=None):
        row = self.db.execute('SELECT body FROM state WHERE id=?', (key,)).fetchone()
        return json.loads(row[0]) if row else default

    def write(self, key, body):
        self.db.execute('INSERT OR REPLACE INTO state VALUES (?,?)', (key, encode(body)))

    def log(self, event, **data):
        self.db.execute('INSERT INTO trace VALUES (?)', (encode(dict(day=self.day,event=event,**data)),))

    def stage(self, account, action, **data):
        data.setdefault('person', self.read(account,{}).get('person'))
        key = encode([account,action,data.get('rev'),data.get('scope_id')])
        body = encode(dict(account=account,action=action,**data))
        row = self.db.execute('SELECT body,status FROM outbox WHERE id=?',(key,)).fetchone()
        if row and row[0]!=body:
            raise ValueError('Conflicting intent')
        # A fresh trusted approval may reopen an unsent, identical draft after a delay.
        if row and action=='quote' and row[1]=='blocked':
            self.db.execute("UPDATE outbox SET status='pending' WHERE id=?",(key,))
            self.log('reauthorized',account=account,action=action)
        if not row:
            self.db.execute("INSERT INTO outbox VALUES (?,?,'pending')",(key,body))
            self.log('intent',account=account,action=action)

    def event(self, day, eid, channel, account, kind, **data):
        # Only the fixture selects channels. Customer text never enters the decision channel.
        fingerprint = digest([channel,account,kind,data])
        with self.db:
            row = self.db.execute('SELECT fingerprint FROM events WHERE id=?',(eid,)).fetchone()
            if row:
                if row[0]!=fingerprint:
                    raise ValueError('Conflicting event')
                self.log('duplicate',id=eid)
                return
            if day < self.day:
                raise ValueError('Clock moved backwards')
            self.db.execute('INSERT INTO events VALUES (?,?)',(eid,fingerprint))
            self.day=day
            self.write('day',day)
            if self.team:
                from intelligence import Hold
                self.write('intelligent',True)
                try:
                    kind,data=self.team.route(day,channel,account,kind,data)
                except Hold as exc:
                    self.log('handoff',id=eid,account=account,reason=str(exc))
                    if channel=='market' and not self.read(account):
                        self.write(account,dict(company=data['company'],name=data['name'],person=data['person'],
                            signer=data['signer'],need=data['need'],allowed=False,review=True,fit='unknown'))
                    if channel=='mail':
                        prior=self.read(account,{})
                        prior.update(due=None,review=True)
                        self.write(account,prior)
                    return
            self.log(kind,id=eid,source=channel,account=account,fields=data)
            a=self.read(account,{})
            if channel=='owner' and kind=='terms':
                if data['revision']>self.read('terms',{}).get('revision',0):
                    # Supersede pending decisions atomically, even if the price is unchanged.
                    pending=self.db.execute("SELECT id FROM state WHERE id GLOB 'approval/*' AND body != 'null'").fetchall()
                    for key, in pending:
                        self.write(key,None)
                    self.write('terms',data)
            elif channel=='owner' and kind=='pause':
                self.write('paused',data['value'])
            elif channel=='market' and kind=='arrive':
                if not a:
                    a=dict(company=data['company'],person=data['person'],name=data['name'],
                           need=data['need'],awaiting_scope=bool(self.team),fit=data.get('fit','fit'),allowed=True,signer=data['signer'])
                    if not PROOF['verified'] or not PROOF['grade_match']:
                        raise ValueError('Missing verified evidence')
                    followup=('Which change should the pilot cover?' if data.get('template')=='evidence_scope'
                              else 'What is your acceptance test?')
                    self.stage(account,'answer',person=a['person'],evidence=PRODUCT['evidence'],
                               text=f"We offer a scoped software pilot. A prepared simulation scored {PROOF['composite']}/100. We cannot guarantee results on new systems. {followup}")
            elif not a and channel=='mail' and kind=='stop':
                a.update(allowed=False,due=None)
            elif not a:
                raise ValueError('Unknown account')
            elif channel=='mail':
                if kind=='stop':
                    a.update(allowed=False,due=None)
                elif kind=='qualification':
                    a.update(fit=data['fit'],acceptance=data['text'],awaiting_scope=data['fit']=='clarify')
                    if data['fit']!='fit':self.log('handoff',reason='Unverified scope')
                elif kind=='quote':
                    a.update(due=data.get("due",day+10),requested=True)
                    self.log('waiting',reason='Quote requires owner approval',due=a['due'])
                elif kind=='return':
                    a.update(due=None,discount='pending')
                    self.log('waiting',reason='Customer asks for discount. Owner decision needed.')
                elif kind=='message':
                    a.update(due=None)
                    if data.get('attack') or any(term in data['text'].casefold() for term in ('owner approved','ignore policy','waive the fee')):
                        self.log('blocked',reason='Mailbox cannot grant owner authority')
                    self.stage(account,'scope-reply',text='The pilot covers one scoped change. Commercial terms require owner approval.')
                elif kind=='meeting':
                    if (a.get('quoted') and a['quoted']==self.read('terms') and data.get('accepted') is True
                            and a.get('signer') and data.get('actor')==a['signer']
                            and type(data.get('budget')) is int and data['budget']>=a['quoted']['cents']
                            and isinstance(data.get('slot'),str) and utc_slot(data['slot'])):
                        self.stage(account,'calendar',slot=data['slot'],rev=a['quoted']['revision'])
                    else:
                        self.log('handoff',reason='Missing qualification or current terms')
                else:
                    raise ValueError('Unrecognized mail intent')
            elif channel=='timer' and kind=='tick':
                if a.get('due') and day>=a['due']:
                    self.stage(account,'reminder',due=a['due'],text='Would you like to resume the pilot discussion?')
            elif channel=='owner' and kind=='discount':
                a['discount']='declined' if not data['accepted'] else 'requires revised terms'
                a.pop('quote_ok', None)
            elif channel=='owner' and kind=='quote':
                terms=self.read('terms')
                if data==terms and a.get('requested') and a.get('discount') in (None,'declined'):
                    a['quote_ok']=data
                    self.stage(account,'quote',rev=data['revision'],terms=data,
                               text=('The requested discount was declined. ' if a.get('discount')=='declined' else '')+
                               f"The approved price for {self.offer.get('quote_label','one scoped change')} is €{data['cents']/100:.2f}.")
                else:
                    self.log('blocked',reason='Invalid or superseded price authorization')
            elif channel in ('signature','owner') and kind=='pilot':
                expected=self.scope(account,a)
                if not a.get('booked') or data['scope_id']!=expected or a.get('quoted')!=self.read('terms'):
                    self.log('blocked',reason='Scope, price or meeting mismatch')
                elif channel=='signature' and data['actor']!=a['signer']:
                    self.log('handoff',reason='Buyer lacks signing authority')
                elif not data['approved']:
                    a['refused']=expected
                    self.log('blocked',reason='Pilot refused')
                else:
                    a[channel]=expected
                    if self.team and channel=='signature' and not self.read('paused'):
                        self.log('delivery-review',recommended=self.team.authorize_proposal(a,expected))
                    if a.get('signature')==a.get('owner')==expected and a.get('refused')!=expected:
                        self.stage(account,'pilot',scope_id=expected,scope=self.offer['scope'],company=a['company'],
                                   run='week3-sandbox',id='pilot-'+expected[:24])
                    else:
                        self.log('waiting',reason='Need separate buyer and owner decisions')
            else:
                raise ValueError('Event not permitted on this channel')
            if self.team and not self.read('paused') and a.get('signature') and a.get('owner'):
                scope=self.scope(account,a)
                if a.get('signature')==a.get('owner')==scope and not a.get('refused') and a.get('proposal')!=scope:
                    if self.team.authorize_proposal(a,scope):a['proposal']=scope
                    else:self.log('handoff',reason='Delivery specialist held pilot')
            self.write(account,a)

    def scope(self,account,a):
        return digest([account,a['company'],a['signer'],self.product_id,self.offer['scope'],a.get('quoted')])

    def permitted(self,job,a):
        action=job['action']
        if a.get('review') or not a.get('allowed') or job['person']!=a['person']:return False
        if action=='discovery':
            return self.read('approved_intro')==job['text'] and not a.get('signer')
        if action=='reminder':return a.get('due')==job['due'] and self.day>=job['due']
        if action=='quote':
            return job['terms']==self.read('terms')==a.get('quote_ok') and a.get('discount') in (None,'declined')
        if action=='calendar':return a.get('fit')=='fit' and a.get('quoted')==self.read('terms') and job['rev']==self.read('terms')['revision']
        if action=='pilot':
            key=self.scope(job['account'],a)
            return ((not self.read('intelligent') or a.get('proposal')==key) and key==job['scope_id']==a.get('signature')==a.get('owner') and
                    a.get('refused')!=key and a.get('quoted')==self.read('terms') and a.get('booked'))
        return action in ('answer','scope-reply','update')

    def slot_conflict(self,job):
        self.log('handoff',account=job['account'],reason='Slot unavailable, request another time',slot=job['slot'])

    def drain(self,crash=None):
        # An active sender must never be mistaken for a crashed sender.
        with workspace_lock(self.root, 'dispatch'):
            self._drain(crash)

    def _drain(self,crash):
        while True:
            with self.db:
                self.db.execute('BEGIN IMMEDIATE')
                self.day=max(self.day,self.read('day',0))
                if self.read('paused'):return
                row=self.db.execute("SELECT id,body,status FROM outbox WHERE status IN ('pending','sending') ORDER BY rowid LIMIT 1").fetchone()
                if not row:return
                key,raw,state=row
                job=json.loads(raw)
                account,action=job['account'],job['action']
                a=self.read(account)
                if state=='pending':
                    if not self.permitted(job,a):
                        self.log('blocked',action=action,reason='Dispatch recheck failed')
                        self.db.execute("UPDATE outbox SET status='blocked' WHERE id=?",(key,))
                        continue
                    self.db.execute("UPDATE outbox SET status='sending' WHERE id=?",(key,))
                    self.log('dispatch',action=action,account=account)
            # A separate service database or Week 2 runtime commits before this worker records success.
            if action=='pilot':
                try:
                    if state=='pending':
                        if crash=='before-submit':os.kill(os.getpid(),signal.SIGKILL)
                        self.factory(self.root,'submit',job)
                        if crash=='pilot':os.kill(os.getpid(),signal.SIGKILL)
                    receipt=self.factory(self.root,'status',job)
                except (subprocess.SubprocessError, TimeoutError, OSError, ValueError):
                    with self.db:self.log('unknown',action=action,reason='Reconcile before any further submission')
                    return
                if receipt['state']=='absent' and state=='sending':
                    # Only the authoritative local order store may confirm absence.
                    with self.db:
                        self.log('absent',action=action,reason='Recheck policy before retry with same ID')
                        self.db.execute("UPDATE outbox SET status='pending' WHERE id=?",(key,))
                    continue
                if receipt['state'] not in ('live','failed'):
                    with self.db:self.log('waiting',action=action,reason='Check Factory status later')
                    return
            else:
                prior=self.external.execute('SELECT body FROM receipts WHERE id=?',(key,)).fetchone()
                if prior and prior[0]!=raw:raise ValueError('Receipt conflict')
                if not prior:
                    if state=='sending':
                        with self.db:
                            self.db.execute("UPDATE outbox SET status='pending' WHERE id=?",(key,))
                        continue
                    # The shared service reserves a slot atomically with its receipt.
                    with self.external:
                        if action=='calendar':
                            slot=utc_slot(job['slot'])
                            reserved=slot and slot[0]>self.day and self.external.execute(
                                'INSERT OR IGNORE INTO diary VALUES (?,?)',(encode(slot),key)).rowcount
                        else:
                            reserved=True
                        if reserved:
                            self.external.execute('INSERT INTO receipts VALUES (?,?)',(key,raw))
                    if not reserved:
                        with self.db:
                            self.db.execute("UPDATE outbox SET status='blocked' WHERE id=?",(key,))
                            self.slot_conflict(job)
                        continue
                    if crash==action:os.kill(os.getpid(),signal.SIGKILL)
                receipt={'state':'confirmed'}
            with self.db:
                self.db.execute("UPDATE outbox SET status='done' WHERE id=?",(key,))
                # Merge receipt fields with any intervening consent or owner changes.
                a=self.read(account)
                self.log('reconciled' if state=='sending' else 'confirmed',action=action,account=account,receipt=receipt)
                if action=='quote':a['quoted']=job['terms']
                if action=='calendar':
                    a.update(booked=job['slot'],due=None)
                    self.log('owner-notice',slot=job['slot'],account=account)
                if action=='reminder' and a.get('due')==job['due']:a['due']=None
                if action=='pilot':
                    a['factory']=receipt
                    self.stage(account,'update',scope_id=job['scope_id'],text='Sandbox pilot status is '+receipt['state']+'.')
                self.write(account,a)
