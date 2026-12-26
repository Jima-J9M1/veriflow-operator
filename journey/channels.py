"""Local delivery adapters. The order key is reused across every retry."""
import json
import sqlite3
from desk import ROOT, factory, digest, encode

def inspect_spec(text):
    fields=('actor','behavior','acceptance')
    sections={k.strip().lower():v.strip() for line in text.splitlines() if ':' in line
              for k,v in [line.split(':',1)]}
    return {'missing':[field for field in fields if not sections.get(field)],
            'present':[field for field in fields if sections.get(field)]}

def review(root,op,job):
    db=sqlite3.connect(root/'reviews.sqlite')
    try:
        db.execute('CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, fingerprint TEXT, report TEXT)')
        key=job['id']
        fingerprint=digest(job)
        if op=='submit':
            with db:
                db.execute('INSERT OR IGNORE INTO orders VALUES (?,?,?)',
                           (key,fingerprint,encode(inspect_spec(job['scope']))))
        row=db.execute('SELECT fingerprint,report FROM orders WHERE id=?',(key,)).fetchone()
        if not row:return {'state':'absent'}
        if row[0]!=fingerprint:raise ValueError('Conflicting review order')
        return dict(state='live',commit=digest(row[1]),report=json.loads(row[1]),orders=1)
    finally:db.close()

CHANNELS={'factory-v1':factory,'review-queue':review}
