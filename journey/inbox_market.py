"""Local service bridge for one authenticated buyer in a session."""
from discovery import DiscoveryPlanner, missing
from swan_operator import fingerprint
from consent import withdrawal


def outcome(status, reason):
    return dict(disposition=status, reason=reason)


class Market:
    """Permissions come from an independent source, never fields in the buyer text."""

    def __init__(self, desk, account, authorize):
        self.d = desk
        self.k = account
        self.authorize = authorize
        self.planner = DiscoveryPlanner(desk, [])

    def accepts(self, eid, event):
        p = event.get('payload')
        if not isinstance(p,dict) or type(p.get('day'))!=int or not 1<=p['day']<=28:
            return False
        return self.authorized_payload(self.authorize(eid, fingerprint(event)),event,p)

    def authorized_payload(self,source,event,p):
        self.source = source
        kind = event.get('kind')
        if kind in ('disclosure','meeting'):
            return self.source=='buyer' and isinstance(p.get('text'),str) and bool(p['text'].strip())
        if kind=='signature':
            return self.source=='signature' and isinstance(p.get('scope'),str)
        if self.source!='owner':
            return False
        if kind=='pause':
            return type(p.get('value'))==bool
        if kind=='production':
            return type(p.get('approved'))==bool and isinstance(p.get('scope'),str)
        if kind in ('terms','quote'):
            return all(type(p.get(k))==int and p[k]>0 for k in ('revision','cents'))
        return False

    def apply(self, eid, event, suppressed):
        d,k=self.d,self.k
        kind,p=event['kind'],event['payload']
        day=p['day']
        self.kind=kind
        key='inbox/'+eid
        a=d.read(k,{})
        if self.source=='buyer' and (suppressed or withdrawal(p['text'])):
            # Consent may be withdrawn during a pause or by a delayed message.
            with d.db:
                a.update(allowed=False,due=None)
                d.write(k,a)
                d.write('approval/'+k,None)
                d.log('policy-stop',account=k,reason='Withdrawal in inbox')
            return outcome('suppress','Withdrawal applied')
        if not a.get('allowed'):
            return outcome('suppress','No contact permission')
        if day<d.day:
            return outcome('review','Out-of-order event')
        if kind=='pause':
            d.event(day,key,'owner','campaign','pause',value=p['value'])
            if p['value']:return outcome('processed','Dispatch paused')
        elif d.read('paused'):
            return outcome('review','Paused. Reconfirm before acting')
        elif a.get('review'):
            return outcome('review','Account awaiting review')
        elif kind=='terms':
            current=d.read('terms')
            if current and p['revision']<=current['revision'] and current!={x:p[x] for x in ('revision','cents')}:
                return outcome('review','Stale price')
            d.event(day,key,'owner','campaign','terms',revision=p['revision'],cents=p['cents'])
        elif kind=='disclosure':
            if not d.read('terms'):
                return outcome('review','No approved price')
            with d.db:
                d.day=day
                d.write('day',day)
            d.disclose(key,k,a['person'],p['text'],{})
        elif kind=='quote':
            terms={x:p[x] for x in ('revision','cents')}
            if (d.read('approval/'+k) or {}).get('terms')!=terms or d.read('terms')!=terms:
                if a.get('quoted')==terms:
                    return outcome('processed','Already quoted')
                return outcome('review','No matching pending price')
            d.event(day,key,'owner',k,'quote',**terms)
        elif kind=='meeting':
            if not a.get('quoted') or a.get('quoted')!=d.read('terms'):
                return outcome('review','No current quote')
            d.event(day,key,'mail',k,'inbound',text=p['text'],calendar_acceptance=p.get('calendar_acceptance'))
        else:
            if not a.get('booked') or p['scope']!=d.scope(k,a) or a.get('quoted')!=d.read('terms'):
                return outcome('review','Stale scope or missing appointment')
            if kind=='signature':
                d.event(day,key,'signature',k,'pilot',actor=a['signer'],approved=True,scope_id=p['scope'])
            else:
                if a.get('signature')!=p['scope']:
                    return outcome('review','Signature required')
                d.event(day,key,'owner',k,'pilot',approved=p['approved'],scope_id=p['scope'])
        if d.read(k).get('review'):
            return outcome('review','Business rule requires review')
        return outcome('plan','Applied')

    def plan(self):
        d,k=self.d,self.k
        a=d.read(k)
        if a.get('booked') or a.get('review') or not a.get('allowed'):return
        terms=d.read('terms')
        if not terms:return
        with d.db:
            topic=missing(a,d.day,terms)
            if topic and self.kind=='disclosure':
                self.planner.ask(k,a,'ask/'+topic)
            elif (a.get('fit')=='fit' and a.get('requested') and a.get('budget',0)>=terms['cents']
                  and a.get('quoted')!=terms and d.day>=a.get('quiet',0)):
                self.planner.request_approval(k,terms)

    def dispatch(self):
        d,k=self.d,self.k
        d.drain()
        # An ambiguous send must be reconciled by status before retrying.
        if d.db.execute("SELECT 1 FROM outbox WHERE status='sending'").fetchone():
            d.drain()
        a=d.read(k)
        if d.db.execute("SELECT 1 FROM outbox WHERE status IN ('pending','sending')").fetchone():
            return outcome('review','Unconfirmed service operation')
        if self.kind=='quote' and a.get('quoted')==d.read('terms'):
            with d.db:d.write('approval/'+k,None)
        if a.get('review') or d.db.execute("SELECT 1 FROM outbox WHERE status='blocked'").fetchone():
            return outcome('review','Dispatch blocked')
        if a.get('refused'):
            return outcome('processed','Owner refused production')
        if a.get('factory'):
            return outcome('processed','Service status '+a['factory']['state'])
        if d.read('approval/'+k):
            return outcome('processed','Awaiting price approval')
        return outcome('processed','Awaiting next event')
