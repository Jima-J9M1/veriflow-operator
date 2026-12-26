"""Durable inbound operator sessions. No outbound world actions in this adapter."""
import hashlib
import json
import os
import re
import sqlite3
import sys
from pathlib import Path
from consent import withdrawal
from swan_events import instant

TOOLS=('describe','start_session','deliver','status','stop')
PRIVATE=re.compile('token|secret|password|credential|authorization|api[_-]?key|bearer|headers|door|mcp_url',re.I)

def public(value):
    if isinstance(value,dict):return {k:public(v) for k,v in value.items() if not PRIVATE.search(k)}
    if isinstance(value,list):return [public(v) for v in value]
    return value

def encode(value):
    return json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False)

def fingerprint(value):
    return hashlib.sha256(encode(value).encode()).hexdigest()

def error(code):
    return {'error':{'code':code,'message':code.replace('_',' ')}}

def output(**data):
    return {'output':data}

def identifier(value):
    return isinstance(value,str) and 0<len(value.strip())<=512

class Operator:
    def __init__(self,path):
        self.db=sqlite3.connect(path,timeout=2)
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS clocks(
          run TEXT,session TEXT,unit TEXT,stamp REAL,deadline REAL,PRIMARY KEY(run,session));
        CREATE TABLE IF NOT EXISTS sessions(
          run TEXT, session TEXT, start_hash TEXT, brief TEXT, stopped INTEGER DEFAULT 0,
          PRIMARY KEY(run,session));
        CREATE TABLE IF NOT EXISTS inbox(
          run TEXT, session TEXT, event TEXT, digest TEXT, body TEXT, disposition TEXT,
          PRIMARY KEY(run,session,event));
        CREATE TABLE IF NOT EXISTS delivery_variants(
          run TEXT, session TEXT, event TEXT, digest TEXT, changed_content INTEGER,
          PRIMARY KEY(run,session,event,digest));
        CREATE TABLE IF NOT EXISTS replies(
          run TEXT, message TEXT, digest TEXT, response TEXT, PRIMARY KEY(run,message));
        """ + Path(__file__).with_name("outbound.sql").read_text())

    def handle(self,item):
        tool=item.get('tool')
        args=item.get('args',{})
        mid=item.get('message_id')
        if tool not in TOOLS:return error('unknown_tool')
        if not identifier(mid) or type(args)!=dict:return error('invalid_request')
        run=item.get('run_id') or ''
        if run and not identifier(run):return error('invalid_run')
        if run and args.get('run_id') and args['run_id']!=run:return error('run_mismatch')
        key=(run,mid)
        digest=fingerprint([tool,args])
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            old=self.db.execute('SELECT digest,response FROM replies WHERE run=? AND message=?',key).fetchone()
            if old:return json.loads(old[1]) if old[0]==digest else error('message_conflict')
            result=self.dispatch(tool,args,run)
            self.db.execute('INSERT INTO replies VALUES (?,?,?,?)',(*key,digest,encode(result)))
            return result

    def dispatch(self,tool,args,run):
        if tool=='describe':
            return output(contract_version='1',name='VeriFlow',version='1.0.0',
                          capabilities=list(TOOLS),contract='operator')
        # Relay contract checks can omit the envelope run ID. Never borrow a live session.

        sid=args.get('session_id') or run or 'unscoped'
        if not identifier(sid):return error('missing_session')
        key=(run,sid)
        row=self.db.execute('SELECT start_hash,stopped FROM sessions WHERE run=? AND session=?',key).fetchone()
        if tool=='start_session':
            if row:
                if row[0]!=fingerprint(args):return error('session_conflict')
                return output(accepted=True)
            if 'virtual_now' in args:
                try:
                    unit,now=instant(args['virtual_now'])
                    deadline=None
                    if args.get('deadline_at') is not None:
                        end_unit,deadline=instant(args['deadline_at'])
                        if unit!=end_unit or deadline<now:raise ValueError
                except (ValueError,OverflowError,OSError):
                    return output(accepted=False,message='Invalid virtual time range')
                self.db.execute('INSERT INTO clocks VALUES(?,?,?,?,?)',(*key,unit,now,deadline))
            self.db.execute('INSERT OR IGNORE INTO sessions(run,session,start_hash,brief) VALUES (?,?,?,?)',
                            (*key,fingerprint(args),encode(public(args))))
            return output(accepted=True)
        if not row:return error('unknown_session')
        if tool=='stop':
            self.db.execute('UPDATE sessions SET stopped=1 WHERE run=? AND session=?',key)
            self.db.execute("UPDATE market_work SET state='review',outcome='Stopped before confirmation' WHERE run=? AND session=? AND state IN ('pending','waiting')",key)
            return output(stopped=True)
        if tool=='status':
            if row[1]:return output(state='stopped')
            pending=self.db.execute("SELECT 1 FROM inbox WHERE run=? AND session=? AND disposition IN ('pending','suppress') LIMIT 1",key).fetchone()
            held=self.db.execute('SELECT 1 FROM outbound_holds WHERE run=? AND session=?',key).fetchone()
            outbound=self.db.execute("SELECT 1 FROM outbound WHERE run=? AND session=? AND state!='done' LIMIT 1",key).fetchone()
            market=self.db.execute("SELECT 1 FROM market_work WHERE run=? AND session=? AND state='pending' LIMIT 1",key).fetchone()
            return output(state='working' if market or pending or outbound or held else 'idle')
        event=args.get('event',args)
        if not isinstance(event,dict):return error('invalid_event')
        eid=args.get('event_id') or event.get('event_id') or event.get('id') or args.get('request_id')
        if not identifier(eid):return error('missing_event_id')
        prior=self.db.execute('SELECT digest,body FROM inbox WHERE run=? AND session=? AND event=?',(*key,eid)).fetchone()
        if prior and prior[0]!=fingerprint(args):
            # Never replace the first business event. The relay returns its frozen
            # answer when available. Keep only digests for variant investigation.
            original=json.loads(prior[1])
            previous=original.get('event',original)
            if not isinstance(previous.get('kind'),str) or event.get('kind')!=previous['kind']:
                return error('event_conflict')
            def business(value):
                return {k:v for k,v in value.items() if k!='virtual_now'}
            changed=business(previous)!=business(event)
            self.db.execute('INSERT OR IGNORE INTO delivery_variants VALUES(?,?,?,?,?)',
                            (*key,eid,fingerprint(args),int(changed)))
            return output(event_id=eid,status='deferred',summary='Recorded for processing')
        if row[1] and not prior:return error('session_stopped')
        body=event.get('payload',event)
        text=body.get('text','') if isinstance(body,dict) else ''
        # Prioritize a candidate withdrawal. Only the binding can authenticate it.
        if event.get('kind')=='mail.received' and isinstance(body,dict) and isinstance(body.get('data'),dict):
            text=body['data'].get('text','')
        elif event.get('kind')=='mail.received' and isinstance(body,dict):
            text=body.get('body',text)
        disposition='suppress' if isinstance(text,str) and withdrawal(text) else 'pending'
        self.db.execute('INSERT OR IGNORE INTO inbox VALUES (?,?,?,?,?,?)',
                        (*key,eid,fingerprint(args),encode(public(args)),disposition))
        return output(event_id=eid,status='deferred',summary='Recorded for processing')

if __name__=='__main__':
    os.umask(0o077)
    folder=Path(__file__).resolve().parents[1]/'traces/swan/state'
    folder.mkdir(parents=True,exist_ok=True)
    operator=Operator(Path(sys.argv[1]) if len(sys.argv)==2 else folder/'operator.sqlite')
    try:print(encode(operator.handle(json.load(sys.stdin))))
    finally:operator.db.close()
