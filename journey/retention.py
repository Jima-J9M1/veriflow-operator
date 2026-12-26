"""Scoped logical retention operations for an idle local operator."""
import json
from desk import encode

def compact(d):
    # Remove superseded non-current values from working facts. Never rebuild live state from text.
    with d.db:
        d.db.execute('DELETE FROM facts WHERE rowid NOT IN (SELECT MAX(rowid) FROM facts GROUP BY account)')
        d.log('compaction',reason='Kept current facts, full task ledger and open commitments')

def forget(d,k):
    """Retire one canonical prospect, retaining only suppression and receipt identities.

    Externally archived traces, independent delivery services and model providers require
    their own retention process. This operation covers the active local workspace.
    """
    a=d.read(k,{})
    if not (a.get('person') or a.get('forgotten')):raise ValueError('Unknown prospect')
    if d.db.execute("SELECT 1 FROM outbox WHERE status='sending'").fetchone():
        raise RuntimeError('Reconcile in-flight work first')
    tombstone=dict(allowed=False,forgotten=True,due=None)
    with d.db:
        d.write(k,tombstone)
        d.db.execute('DELETE FROM facts WHERE account=?',(k,))
        for key,raw in list(d.db.execute('SELECT id,body FROM state')):
            if key in ('approval/'+k,'signature/'+k,'pilot/'+k):
                d.db.execute('DELETE FROM state WHERE id=?',(key,))
            if key.startswith('snapshot/'):
                snap=json.loads(raw)
                snap['prospects'].pop(k,None)
                snap['approvals'].pop(k,None)
                snap['facts']=[e for e in snap['facts'] if e['account']!=k]
                snap['work']=[e for e in snap['work'] if e['job']['account']!=k]
                d.write(key,snap)
        for key,raw in list(d.db.execute('SELECT id,body FROM outbox')):
            if json.loads(raw)['account']==k:
                d.db.execute('DELETE FROM outbox WHERE id=?',(key,))
        for row,raw in list(d.db.execute('SELECT rowid,body FROM trace')):
            t=json.loads(raw)
            if t.get('account')==k:
                d.db.execute('DELETE FROM trace WHERE rowid=?',(row,))
        d.log('forgotten',account=k,reason='Suppression retained')
    with d.external:
        for key,raw in list(d.external.execute('SELECT id,body FROM receipts')):
            receipt=json.loads(raw)
            if receipt['account']==k:
                d.external.execute('UPDATE receipts SET body=? WHERE id=?',
                    (encode(dict(account=k,action=receipt['action'],forgotten=True)),key))
    gateway=getattr(d.gateway,'g',None)
    if gateway:
        gateway.cache.clear()
        for index,call in enumerate(gateway.calls):
            if call.get('account')==k:
                gateway.calls[index]={'forgotten':True,'day':call['day'],'agent':call['agent']}
        if d.gateway.live:
            from sales import save
            save(d.gateway.path,gateway.calls)
