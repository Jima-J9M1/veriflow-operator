"""Summarize Market Week without reproducing session secrets or customer text."""
import json
import sqlite3
import sys
from pathlib import Path
from contextlib import closing

def reconcile(outcomes,grade):
    # A missing grader miss does not prove the underlying service write.
    misses=[dict(phase=p['phase'],**m) for p in grade['phases'] for m in p['misses']]
    done={w['event'] for w in outcomes if w['state']=='done'}
    return dict(score=grade['score'],misses=misses,
                local_done_but_missed=sorted({m['case'] for m in misses
                    if m['axis']=='end_state' and m['case'] in done}))

def compare_replies(messages,outcomes,replies,grade):
    # Only successful transport replies count. A worker disposition is not a world receipt.
    misses={m['case'] for phase in (grade or {}).get('phases',[]) for m in phase['misses']
            if m['axis']=='end_state'}
    rows=[]
    for message in messages:
        event=message['event']
        work=next((w for w in outcomes if w['event']==event),{})
        sent=[r for r in replies if r['event_id']==event]
        first=sent[0] if sent else {}
        flags=[]
        if not sent:flags.append('no_recorded_reply')
        if any((r['status'],r['summary'])!=(first['status'],first['summary']) for r in sent):
            flags.append('duplicate_reply_changed')
        if first.get('status')=='handled' and work.get('state')!='done':
            flags.append('handled_without_local_confirmation')
        if first.get('status')=='deferred' and work.get('state')=='done':
            flags.append('completed_after_deferral')
        if event in misses:flags.append('swan_end_state_miss')
        rows.append(dict(event=event,replies=len(sent),first_at=first.get('at'),
                         status=first.get('status'),summary=first.get('summary'),
                         local_state=work.get('state'),outcome=work.get('outcome'),flags=flags))
    return rows

def report(folder,run,grades=None):
    path=folder/'operator.sqlite'
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        db.row_factory=sqlite3.Row
        def rows(sql):return [dict(r) for r in db.execute(sql,(run,))]
        sessions=rows('SELECT stopped FROM sessions WHERE run=?')
        if not sessions:raise ValueError('Unknown run')
        messages=rows('SELECT event,disposition FROM inbox WHERE run=? ORDER BY rowid')
        outcomes=rows('SELECT event,state,attempts,outcome FROM market_work WHERE run=? ORDER BY rowid')
        tables={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        links=rows('SELECT event,original FROM market_followups WHERE run=? ORDER BY rowid') if 'market_followups' in tables else []
        purposes=rows("""SELECT json_extract(result,'$.purpose') AS purpose, count(*) AS sends,
                        sum(json_extract(result,'$.spend_cents')) AS known_spend_cents,
                        count(*)-count(json_extract(result,'$.spend_cents')) AS missing_costs
                        FROM market_steps WHERE run=? AND decision='Record communication purpose'
                        GROUP BY purpose""") if 'market_steps' in tables else []
        steps=rows('SELECT event,decision FROM market_steps WHERE run=? ORDER BY rowid') if 'market_steps' in tables else []
        pilots=[]
        if {'market_steps','market_plans'} <= tables:
            pilots=rows("""SELECT w.event,w.state,w.outcome,
                coalesce(json_extract(w.body,'$.investigations'),0) AS investigations,
                max(CASE WHEN s.decision='Verify discovery booking' AND json_extract(s.result,'$.booked')=1 THEN 1 ELSE 0 END) AS meeting_verified,
                max(CASE WHEN s.decision='Reconcile meeting stage' AND json_extract(s.result,'$.verified')=1 THEN 1 ELSE 0 END) AS crm_verified,
                max(CASE WHEN s.decision IN ('Verify issued quote','Verify nonbinding quote','Verify standard quote') AND json_extract(s.result,'$.issued')=1 THEN 1 ELSE 0 END) AS quote_verified,
                max(CASE WHEN s.decision='Verify delivery' AND w.state='done' AND w.outcome='confirmed' THEN 1 ELSE 0 END) AS delivery_verified
                FROM market_work w JOIN market_plans p USING(run,session,event)
                LEFT JOIN market_steps s USING(run,session,event)
                WHERE w.run=? AND json_extract(p.plan,'$.product_id') IS NOT NULL
                GROUP BY w.session,w.event""")
            for item in pilots:
                item['missing_receipts']=[name for name in ('meeting','crm','quote','delivery') if not item[name+'_verified']]
        errors=rows("SELECT json_extract(response,'$.error.code') AS error FROM replies WHERE run=? AND json_extract(response,'$.error.code') IS NOT NULL")
    # A working relay can accept events even if the world MCP handshake failed.
    connection={'state':'unknown','failures':[]}
    sent_replies=[]
    relay=folder/'relay.jsonl'
    if relay.exists():
        for line in relay.read_text().splitlines():
            try:
                entry=json.loads(line)
            except json.JSONDecodeError:
                continue
            if entry.get('run')!=run:continue
            if entry.get('event')=='delivery_replied':
                sent_replies.append({k:entry.get(k) for k in ('event_id','at','status','summary')})
            if entry.get('event')=='world_discovery_failed':
                connection['state']='retrying' if entry.get('retry') else 'failed'
                connection['failures'].append({k:entry.get(k) for k in
                    ('at','stage','attempt','status','transient','retry')})
            elif entry.get('event')=='world_catalogue_ready':
                connection.update(state='ready',tools=entry.get('tools'))
    staff_errors=[]
    directories=[]
    calls=[]
    sends={}
    metrics=[]
    discovery=[]
    ledger=folder/'market.jsonl'
    if ledger.exists():
        for line in ledger.read_text().splitlines():
            record=json.loads(line)
            if record['run']!=run:continue
            fields={
                'Select evidence source':('action','source'),
                'Evaluate evidence plan':('remaining','hold'),
                'Recheck service evidence':('remaining','source','refusal'),
                'Recheck operations capacity':('matched',),
                'Recheck finance approval':('matched',),
                'Check CRM directory':('known','qualified','signer','denied','status'),
                'Recheck buyer before submission':('same','consent','eligible'),
                'Verify owner order decision':('matched','verified','refused'),
                'Check buyer requirements':('purchase_qualification','buyer_authority','missing','requested_week','committed','eligibility','allowed'),
                'Check authority':('capacity','finance','missing'),
                'Check owner evidence':('remaining','source'),
                'Verify refusal and handoff':('sent','handedOff','persisted'),
                'Recheck pending pilot':('verified','current','signer'),
                'Investigate pending purchase':('scoped','verified','eligible','quote'),
                'Check standard quote policy':('allowed','missing'),
                'Verify standard quote':('issued','price_cents'),
                'Verify pilot CRM stage':('before','after','verified'),
                'Verify nonbinding quote':('issued','price_cents'),
                'Review purchase progress':('state','outcome','requiresReview'),
                'Separate meeting from purchase':('purchasePending',),
                'Assess discovery call':('eligible',),
                'Verify discovery qualification':('verified',),
                'Verify discovery booking':('booked','reused','pilotAuthorized'),
                'Confirm call and request signer':('sent',),
                'Reconcile meeting stage':('before','after','verified','updated'),
                'Prepare internal list price':('product_id','price_cents','discount_pct','issued'),
                'Verify issued quote':('price_cents','issued'),
                'Inspect channel inbox':('received','unrecognized','unavailable','withdrawals','rechecks','duplicates','review'),
                'Assess channel return':('zeroReturn','reconcile','revenueMatched','recommendation'),
                'Compare price change':('brief_cents','event_cents','conflict'),
                'Find policy sources':('available','pages'),
                'Check policy currency':('status',),
                'Compare company size rules':('distinct',),
                'Verify current size with owner':('size',),
                'Verify owner terms':('price','size')
            }
            decision=record.get('decision')
            if decision in fields:
                result=record.get('result',{})
                discovery.append(dict(event=record.get('event'),decision=decision,
                                      observed={k:result[k] for k in fields[decision] if k in result}))
            if decision=='Review channel performance':
                metrics.append(record['result'])
            if 'name' in record:
                calls.append(dict(tool=record['name'],response_recorded='value' in record))
                if record['name']=='view' and isinstance(record.get('value'),dict):
                    directories.append({k:record['value'].get(k) for k in ('shape','count','availableRoles')})
                if record['name']=='ask_person' and record.get('unavailable'):
                    staff_errors.append({k:record.get(k) for k in ('at','persona','code','cause')})
                receipt=record.get('value')
                if record['name']=='world_channel_send' and isinstance(receipt,dict) and receipt.get('content_id'):
                    sends[receipt['content_id']]={k:receipt.get(k) for k in (
                        'content_id','channel_kind','status','blocked','spend_cents',
                        'projected_engagements','projected_conversions','projected_revenue_cents')}
    unresolved=[m['event'] for m in messages if m['disposition'] in ('pending','suppress','review')]
    unresolved.extend(w['event'] for w in outcomes if w['state']!='done')
    close=dict(confirmed=sum(w['state']=='done' for w in outcomes),
               unresolved=list(dict.fromkeys(unresolved)),
               pending=sum(w['state']=='pending' for w in outcomes),
               stopped=all(s['stopped'] for s in sessions))
    grade=next((g for g in grades or [] if g['run']==run),None)
    by_event={w['event']:w for w in outcomes}
    linked=[dict(by_event[l['original']],event=l['event']) for l in links if l['original'] in by_event]
    return dict(pilots=pilots,delivery_audit=compare_replies(messages,outcomes+linked,sent_replies,grade),
                followups=links,communication_purposes=purposes,
                staff_errors=staff_errors,directories=directories,
                world_discovery=connection,discovery=discovery,channel_metrics=metrics,channel_receipts=list(sends.values()),swan=reconcile(outcomes,grade) if grade else None,close=close,steps=steps,run=run,stopped=all(s['stopped'] for s in sessions),events=messages,
                errors=errors,market_work=outcomes,service_calls=calls)

if __name__=='__main__':
    root=Path(__file__).resolve().parents[1]
    grades=[grade for path in sorted((root/'evals').glob('market-practice-*.json'))
            for grade in json.loads(path.read_text())]
    print(json.dumps(report(root/'traces/swan/state',sys.argv[1],grades),indent=2))
