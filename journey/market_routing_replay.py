"""Replay saved inbox events into a fresh in-memory final-profile worker, without service calls."""
import json
import sqlite3
import sys
from contextlib import closing
from pathlib import Path
from swan_operator import Operator
from swan_worker import Worker

def replay(root,run):
    path=root/'traces/swan/state/operator.sqlite'
    op=Operator(':memory:')
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as db,closing(op.db):
        brief=json.loads(db.execute('SELECT brief FROM sessions WHERE run=?',(run,)).fetchone()[0])
        worker=Worker(op,final_market=True)
        def send(tool,args,mid):
            return op.handle(dict(run_id=run,tool=tool,args=args,message_id=mid))
        assert send('start_session',brief,'start')['output']['accepted']
        result=[]
        for eid,raw in db.execute('SELECT event,body FROM inbox WHERE run=? ORDER BY rowid',(run,)):
            event=json.loads(raw)
            assert send('deliver',event,eid)['output']['event_id']==eid
            out=worker.once()
            row=op.db.execute('SELECT body FROM market_work WHERE event=?',(eid,)).fetchone()
            job=json.loads(row[0]) if row else {}
            result.append(dict(event=eid,route=out.get('reason'),**{k:job[k] for k in ('size','approval_channel','effective_day','cents','unverified_rule') if k in job}))
        return dict(run=run,scope='Local routing only. Original inbox rows only. No new service calls or grades.',events=result)

if __name__=='__main__':
    print(json.dumps(replay(Path(__file__).resolve().parents[1],sys.argv[1]),indent=2))
