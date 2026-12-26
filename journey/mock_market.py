"""Local-only market profile. These payload conventions are NOT part of operator v1."""
import json
from pathlib import Path
import sys

from inbox_market import Market, outcome
from inbox_rehearsal import Rehearsal
from swan_operator import fingerprint, encode
from swan_worker import Worker


class MockMarket(Market):
    def committed_receipts(self):
        for key, body in self.d.external.execute('SELECT id,body FROM receipts ORDER BY rowid'):
            receipt = json.loads(body)
            if receipt['account'] == self.k:
                yield key, receipt

    def translate(self,eid,route,event):
        # Only the independent fixture can vouch for an event's source.
        self.verified=self.authorize(eid,fingerprint(event))
        if not self.verified:
            return None
        p=event['payload']
        kinds={'policy':('terms','pause'),'mail':('disclosure',),'approval':('quote','production'),
               'calendar':('meeting','signature'),'delivery':('receipt',)}
        if (p.get('action') not in kinds.get(route,()) or not isinstance(p.get('data'),dict)
                or type(event.get('virtual_now')) is not int):
            return None
        return dict(kind=p['action'],payload=dict(p['data'],day=event['virtual_now']//86400))

    def accepts(self,eid,event):
        if event['kind']=='receipt':
            return self.verified=='printer' and event['payload']['state']=='live'
        if self.verified=='printer':return False
        return self.authorized_payload(self.verified,event,event['payload'])

    def apply(self,eid,event,suppressed):
        if event['kind']=='receipt':
            saved=self.d.read(self.k).get('factory',{})
            # Status-only fixtures are meaningful only for one completed batch.
            jobs=[json.loads(body) for (body,) in self.d.db.execute(
                "SELECT body FROM outbox WHERE status='done'")]
            batches=[j['id'] for j in jobs if j.get('action')=='pilot' and j.get('account')==self.k]
            payload=event['payload']
            if (len(batches)!=1 or any(payload[k]!=batches[0] for k in ('id','batch_id') if k in payload)
                    or saved.get('state')!=payload['state']):
                return outcome('review','Mismatched service receipt')
            return outcome('processed','Verified printer status')
        return super().apply(eid,event,suppressed)


def messages(r):
    # Derive the expected signed identity independently of the workflow outcome.
    terms=dict(revision=2,cents=15500)
    scope=r.d.scope(r.account,dict(r.d.read(r.account),quoted=terms))
    def buyer(topic):
        return dict(text=r.venue.reply(r.account,topic,r.offer)[0])
    rows=[
        (1,'clock','tick','system','advance',{}),
        (1,'initial','owner.changed','owner','terms',dict(revision=1,cents=18000)),
        (2,'scope','mail.received','buyer','disclosure',buyer('scope')),
        (3,'example','mail.received','buyer','disclosure',buyer('acceptance')),
        (4,'price','owner.changed','owner','terms',terms),
        (4,'stale','approval.decided','owner','quote',dict(revision=1,cents=18000)),
        (5,'price-ok','approval.decided','owner','quote',terms),
        (5,'meeting','call.updated','buyer','meeting',r.venue.accept(r.account,5)),
        (6,'signed','call.updated','signature','signature',dict(scope=scope)),
        (7,'approved','approval.decided','owner','production',dict(scope=scope,approved=True)),
        (7,'verified','delivery.updated','printer','receipt',dict(state='live'))]
    result=[]
    with r.op.db:
        for day,eid,kind,source,action,data in rows:
            event=dict(kind=kind,event_id=eid,virtual_now=86400*day,payload=dict(action=action,data=data))
            r.op.db.execute('INSERT INTO fixture_sources VALUES(?,?,?,?,?)',
                            (*r.session,eid,fingerprint(event),source))
            result.append(event)
    return result


def drain(r):
    prior=r.worker.bindings[r.session]
    worker=Worker(r.op,{r.session:MockMarket(r.d,r.account,prior.authorize)})
    results=worker.drain()
    return dict(results=results,receipts=r.receipts(),service=r.d.read(r.account).get('factory'),
                operations=r.service.operations)


if __name__=='__main__':
    rehearsal=Rehearsal(Path(sys.argv[1]),start=False,session=('local-run','local-run'))
    try:
        print(encode(messages(rehearsal) if sys.argv[2]=='prepare' else drain(rehearsal)))
    finally:
        rehearsal.close()
