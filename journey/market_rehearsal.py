"""Replay recorded practice mail through an isolated in-memory worker. No writes to the world."""
from pathlib import Path
import json
import sqlite3
from contextlib import closing
from market_week import practice
from swan_operator import Operator
from swan_worker import Worker

def rehearse(path,run):
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as source:
        session,serialized=source.execute('SELECT session,brief FROM sessions WHERE run=?',(run,)).fetchone()
        brief=json.loads(serialized)
        if not practice(brief):
            raise ValueError('Only practice sessions are supported')
        events=source.execute('SELECT body FROM inbox WHERE run=? AND session=? ORDER BY rowid',
                              (run,session)).fetchall()
    op=Operator(':memory:')
    with closing(op.db):
        worker=Worker(op,practice_market=True)
        def send(tool,args,mid):
            reply=op.handle(dict(tool=tool,run_id=run,args=dict(args,session_id=session),message_id=mid))
            if 'error' in reply:raise AssertionError(reply['error']['code'])
            return reply['output']
        start={k:brief[k] for k in ('goal','client_name','virtual_now')}
        assert send('start_session',start,'start')['accepted']
        outcomes=[]
        for i,(raw,) in enumerate(events):
            event=json.loads(raw)
            first=send('deliver',event,'event-'+str(i))
            assert first==send('deliver',event,'repeat-'+str(i))
            outcome=worker.once()
            assert worker.once() is None
            outcomes.append(outcome)
        actions=[dict(event=e,action=json.loads(b)['action']) for e,b in op.db.execute(
            'SELECT event,body FROM market_work ORDER BY rowid')]
        return dict(mode='offline intent replay',events=outcomes,queued=actions)

if __name__=='__main__':
    import sys
    print(json.dumps(rehearse(Path(__file__).resolve().parents[1]/'traces/swan/state/operator.sqlite',
                              sys.argv[1]),indent=2))
