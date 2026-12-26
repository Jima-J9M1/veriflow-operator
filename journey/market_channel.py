"""Consume a practice channel snapshot locally. Never promote a message to approval."""
import json
import sqlite3
import sys
from collections import Counter
from consent import withdrawal
from market_week import PracticeMarket, practice, final_market, pilot_followup
from swan_events import instant
from swan_operator import fingerprint, identifier


def ingest(db, run, session, channels, rows, *, final=False):
    counts = Counter()
    scope = (run, session)
    owners = {}
    for c in channels:
        if not isinstance(c, dict) or not identifier(c.get('id')):
            continue
        owner = c.get('owner')
        if c['id'] in owners or c.get('mode') != 'direct' or c.get('direction') not in ('both', 'inbound'):
            owners[c['id']] = None
        else:
            owners[c['id']] = owner
    with db:
        db.execute('BEGIN IMMEDIATE')
        active = db.execute('SELECT brief FROM sessions WHERE run=? AND session=? AND stopped=0',scope).fetchone()
        if not active:return {'inactive': True}
        brief=json.loads(active[0])
        if not (final_market(brief,run) if final else practice(brief)):
            return {'inactive': True}
        for item in rows:
            if not isinstance(item, dict):
                counts['review'] += 1
                continue
            person=item.get('from_person',item.get('person_id'))
            lead,channel=item.get('lead_id'),item.get('channel_id')
            if (item.get('person_id',person)!=person or not identifier(person) or not identifier(channel) or owners.get(channel) != 'person:'+person
                    or item.get('direction','inbound') != 'inbound'):
                counts['review'] += 1
                continue
            text = item.get('body',item.get('text',''))
            if not isinstance(text,str):
                text = ''
            optout = item.get('kind') in ('opt_out','optout') or item.get('opted_out') is True or withdrawal(text)
            source_id = item.get('event_id') or item.get('message_id') or item.get('id')
            if not optout and not identifier(source_id):
                counts['review'] += 1
                continue
            # An explicit withdrawal wins even if it collides with an unrelated event ID.
            if optout:
                event = 'withdraw-'+fingerprint(person)
                if db.execute("""SELECT 1 FROM market_work WHERE run=? AND session=?
                        AND json_extract(body,'$.action')='withdraw' AND json_extract(body,'$.person')=?""",
                              (*scope,person)).fetchone():
                    counts['duplicates'] += 1
                    continue
                if db.execute('SELECT 1 FROM market_work WHERE run=? AND session=? AND event=?',(*scope,event)).fetchone():
                    counts['unrecognized'] += 1
                    continue
            else:
                event = source_id
                if db.execute('SELECT 1 FROM inbox WHERE run=? AND session=? AND event=?',(*scope,event)).fetchone():
                    counts['duplicates'] += 1
                    continue
                if not identifier(lead) or not pilot_followup(text):
                    counts['review'] += 1
                    continue
                # Old threads and future-dated messages must not wake an unrelated sale.
                original = db.execute("""SELECT i.body FROM market_work w JOIN inbox i USING(run,session,event)
                    WHERE w.run=? AND w.session=? AND w.state='waiting' AND json_extract(w.body,'$.lead')=?
                    AND json_extract(w.body,'$.person')=? AND json_extract(w.body,'$.action')='booking'""",
                    (*scope,lead,person)).fetchall()
                clock = db.execute('SELECT unit,stamp FROM clocks WHERE run=? AND session=?',scope).fetchone()
                if len(original)!=1 or not clock:
                    counts['review'] += 1
                    continue
                prior = json.loads(original[0][0])
                try:
                    unit, stamp = instant(item.get('virtual_now'))
                    previous_unit, previous = instant(prior.get('event',prior).get('virtual_now'))
                except (ValueError, OverflowError, OSError):
                    counts['review'] += 1
                    continue
                if unit!=clock[0] or unit!=previous_unit or not previous < stamp <= clock[1]:
                    counts['review'] += 1
                    continue
            if db.execute('SELECT 1 FROM market_followups WHERE run=? AND session=? AND event=?',(*scope,event)).fetchone():
                counts['duplicates'] += 1
                continue
            binding = PracticeMarket(db,scope)
            result = binding.apply(event,dict(kind='disclosure',payload=dict(
                lead=lead if identifier(lead) else None, person=person, inbound=True,
                text='Opt out' if optout else text)),optout)
            if optout and result['disposition']=='plan':
                binding.plan()
                binding.dispatch()
                counts['withdrawals'] += 1
            elif result['disposition']=='processed':
                counts['rechecks'] += 1
            else:
                counts['review'] += 1
    return dict(counts)


if __name__=='__main__':
    from contextlib import closing
    with closing(sqlite3.connect(sys.argv[1],timeout=1)) as db:
        print(json.dumps(ingest(db,final='--market-final' in sys.argv[2:],**json.load(sys.stdin))))
