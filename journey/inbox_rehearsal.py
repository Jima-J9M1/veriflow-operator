"""Exercise the relay envelope and real desk with simulated service identities."""
import json
import tempfile
from pathlib import Path
from unittest.mock import patch

from footlight import DoorList, Venues, load, CHANNELS, PRODUCTS, OWNER
from example_replay import EvidenceReplay
from desk import ROOT
from runtime import Runtime
from sales import save
from swan_operator import Operator, fingerprint
from swan_worker import Worker
from inbox_market import Market


class Rehearsal:
    def __init__(self, root, fault=None, *, start=True, session=('local-run','local-session')):
        self.root=root
        self.results=[]
        self.service=DoorList(fault)
        self.world=load('shift')
        self.case=self.world['cases'][8]
        self.venue=Venues(self.world,self.case)
        self.account='venue-a'
        self.session=session
        self.offer=dict(title='Theatre door list export',channel='printer',qualification_version=5,
                        client=self.case['company'],quote_label='one show list',version=1,
                        **{k:self.world[k] for k in ('scope','limit','claim','price')})
        self.open()
        if start:self.send('start_session','start',brief='Local market replay')

    def open(self):
        self.op=Operator(self.root/'inbox.sqlite')
        folder=self.root/fingerprint(self.session)
        folder.mkdir(exist_ok=True)
        with patch.dict(PRODUCTS,{'list':self.offer}),patch.dict(CHANNELS,{'printer':self.service}):
            self.d=Runtime(folder,'list',EvidenceReplay(),dict(OWNER,owner=self.world['owner']))
        if not self.d.read(self.account):
            with self.d.db:
                self.d.write(self.account,dict(company=self.case['company'],person='venue-a-director',
                            signer='venue-a-director',allowed=True,opened=1))
        self.op.db.execute('CREATE TABLE IF NOT EXISTS fixture_sources(run,session,event,digest,source,PRIMARY KEY(run,session,event))')
        def authorize(eid,h):
            row=self.op.db.execute('SELECT source FROM fixture_sources WHERE run=? AND session=? AND event=? AND digest=?',
                                   (*self.session,eid,h)).fetchone()
            return row[0] if row else None
        binding=Market(self.d,self.account,authorize)
        self.worker=Worker(self.op,{self.session:binding})

    def close(self):
        self.op.db.close()
        self.d.close()

    def send(self,tool,mid,**args):
        r=self.op.handle(dict(tool=tool,message_id=mid,run_id=self.session[0],
                             args=dict(session_id=self.session[1],**args)))
        if 'error' in r:raise ValueError(r['error'])
        return r['output']

    def put(self,eid,source,kind,day,**payload):
        event=dict(kind=kind,payload=dict(day=day,**payload))
        # The test driver vouches for origin independently of event contents.
        with self.op.db:
            self.op.db.execute('INSERT INTO fixture_sources VALUES(?,?,?,?,?)',
                               (*self.session,eid,fingerprint(event),source))
        self.send('deliver','msg-'+eid,event_id=eid,event=event)
        return event

    def step(self,*args,**kwargs):
        self.put(*args,**kwargs)
        result=self.worker.once()
        self.results.append(result)
        return result

    def qualify(self):
        self.step('price1','owner','terms',1,revision=1,cents=18000)
        for day,topic in [(2,'scope'),(3,'acceptance')]:
            text,_=self.venue.reply(self.account,topic,self.offer)
            self.step(topic,'buyer','disclosure',day,text=text)

    def book(self):
        self.qualify()
        self.close()
        self.open()
        self.step('price2','owner','terms',4,revision=2,cents=15500)
        self.step('late','owner','quote',4,revision=1,cents=18000)
        self.step('quote','owner','quote',5,revision=2,cents=15500)
        self.step('call','buyer','meeting',5,**self.venue.accept(self.account,5))
        return self.d.scope(self.account,self.d.read(self.account))

    def receipts(self):
        return [json.loads(row[0]) for row in self.d.external.execute('SELECT body FROM receipts ORDER BY rowid')]

    def run(self):
        scope=self.book()
        self.step('sign','signature','signature',6,scope=scope)
        event=self.put('finish','owner','production',7,scope=scope,approved=True)
        self.close()
        self.open()
        self.results.extend(self.worker.drain())
        self.send('deliver','duplicate',event_id='finish',event=event)
        if self.worker.once() is not None:raise ValueError('Duplicate work')
        return dict(engine='langgraph',scenario='Riverbend Comedy',results=self.results,
                    receipts=self.receipts(),operations=self.service.operations,
                    service=self.d.read(self.account).get('factory'),
                    assessment=self.d.read(self.account).get('example_review'))


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp:
        r=Rehearsal(Path(tmp))
        try:
            report=r.run()
            print(json.dumps(report,indent=2))
            save(ROOT/'evals'/'inbox-rehearsal.json',report)
        finally:r.close()
