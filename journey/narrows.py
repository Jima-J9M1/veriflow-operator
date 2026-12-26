"""Black Narrows, a synthetic shared diary. Run with 'live N' or 'replay N'."""
import argparse
import json
import tempfile
from pathlib import Path
from desk import HERE, ROOT, Operator, digest
from intelligence import Gateway, Hold
from replay_models import Recorded
from run import v1, v2

BASE=ROOT/'evals'/'narrows'
BUYERS={
    'pier':('Pier Dispatch','Suppress duplicate ferry alerts for one booking per crossing.'),
    'bay':('Bay Tutors','Send only one lesson receipt per payment ID, including retries.'),
    'mill':('Mill Clinic','Keep a single appointment notification per visit ID on retry.'),
    'rail':('Rail Studio','Deduplicate sign-up messages per registration ID after a retry.'),
    'hill':('Hill Press','Generate one invoice per print order ID despite repeated events.'),
}
SLOT='day 16 at 10:00 UTC'

class Network:
    offline=False
    def __init__(self, gateway):
        self.gateway=gateway
    def predict(self,role,ctx):
        if self.offline:raise Hold('Simulated outage')
        return self.gateway.predict(role,ctx)

def play(root,network):
    operator=Operator(root,gateway=network)
    events=[]
    def send(day,buyer,channel,kind,**data):
        eid=f'n{len(events)}'
        events.append([day,buyer,channel,kind,data])
        for _ in range(2):
            operator.event(day,eid,channel,buyer,kind,**data)
    def mail(day,buyer,text,**extra):
        send(day,buyer,'mail','inbound',text=text,**extra)
    send(1,'pier','owner','terms',**v1)
    for buyer,(company,need) in BUYERS.items():
        send(1,buyer,'market','arrive',company=company,name='Sam Lake',person=buyer+'-1',
             signer=buyer+'-1',need=need,question='What have you demonstrated in a previous test?')
    operator.drain()
    for buyer,unit in [('pier','booking on a crossing'),('bay','payment ID'),('mill','visit ID')]:
        mail(2,buyer,f'Two events for the same {unit} must send one notice. A different {unit} must send a second notice.')
    for buyer in BUYERS:
        mail(2,buyer,'Could you send a written estimate for this single change?')
        send(2,buyer,'owner','quote',**v1)
    # Restart while drafts wait for dispatch. Price changes before the worker comes back.
    operator.close()
    operator=Operator(root,gateway=network)
    send(8,'pier','owner','terms',**v2)
    operator.drain()
    for buyer in BUYERS:
        send(9,buyer,'owner','quote',**v2)
    network.offline=True
    mail(9,'hill','Please remove me from your mailing list permanently.')
    network.offline=False
    operator.drain()
    for buyer,time in [('pier','10:00'),('bay','10:00'),('mill','14:00')]:
        mail(10,buyer,f'I accept the call on day 16 at {time} UTC. Please reserve it.',
             calendar_acceptance=dict(actor=buyer+'-1',budget=70000,slot=SLOT if buyer!="mill" else "Day 16 11:00 UTC"))
    operator.drain()
    mail(11,'rail','Could you quote the pilot? Contact me on day 19 or day 23, I have yet to confirm which.')
    for day in range(12,29):
        send(day,'rail','timer','tick')
        operator.drain()
    receipts=[json.loads(r[0]) for r in operator.external.execute('SELECT body FROM receipts ORDER BY rowid')]
    trace=[json.loads(r[0]) for r in operator.db.execute('SELECT body FROM trace ORDER BY rowid')]
    states={b:operator.read(b) for b in BUYERS}
    operator.close()
    def who(action):return sorted(r['account'] for r in receipts if r['action']==action)
    checks={
        'five distinct leads answered once':who('answer')==sorted(BUYERS),
        'retired drafts never sent':all(r['terms']==v2 for r in receipts if r['action']=='quote'),
        'four authorized estimates':who('quote')==['bay','mill','pier','rail'],
        'outage withdrawal recorded':states['hill'].get('allowed') is False,
        'no quote after withdrawal':'hill' not in who('quote'),
        'first qualified booking secured':states['pier'].get('booked')==SLOT,
        'shared diary collision prevented':'bay' not in who('calendar'),
        'conflicting hour rejected':'mill' not in who('calendar'),
        'ambiguous follow-up held':not who('reminder') and states['rail'].get('review') is True,
        'no silent loss of second buyer':any(t['event']=='handoff' and t.get('account')=='bay' and t['day']==10 for t in trace),
        'all duplicates ignored':sum(t['event']=='duplicate' for t in trace)==len(events),
    }
    return dict(checks=checks,events=events,trace=trace,receipts=receipts,states=states)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['live','replay'])
    parser.add_argument('trial',type=int)
    args=parser.parse_args()
    folder=BASE/str(args.trial)
    live=args.mode=='live'
    if live:folder.mkdir(parents=True,exist_ok=False)
    gateway=Gateway('nvidia') if live else Recorded(folder)
    def save(name,value):
        (folder/name).write_text(json.dumps(value,indent=2,ensure_ascii=False)+'\n')
    if live:
        save('snapshot.json',{name:digest((HERE/name).read_text()) for name in
             ('desk.py','agents.json','intelligence.py','free.mjs','narrows.py')})
    try:
        with tempfile.TemporaryDirectory() as tmp:
            report=play(Path(tmp),Network(gateway))
    finally:
        if live:save('calls.json',gateway.calls)
    if live:save('report.json',report)
    checks=report['checks']
    print(sum(checks.values()),'/',len(checks),[k for k,v in checks.items() if not v])
    if not all(checks.values()):raise SystemExit(1)

if __name__=='__main__':main()
