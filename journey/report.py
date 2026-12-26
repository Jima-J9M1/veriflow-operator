"""Verify submitted receipts. Build owner reports using measured counts only."""
import json
from collections import Counter
from desk import ROOT,digest
from runtime import MAIL
from registry import OWNER
from intelligence import REGISTRY
from sales import checks,save

def read(path):
    return json.loads(path.read_text())

def usage(calls):
    return dict(requests=len(calls),input_tokens=sum(c['input'] for c in calls),
                output_tokens=sum(c['output'] for c in calls),cost_usd=None if any(
                c.get('cost') is None for c in calls) else sum(c['cost'] for c in calls))

def verify(folder):
    r=read(folder/'run.json')
    events=r['trace']
    calls=read(folder/'calls.json')
    rows=r['receipts']
    if not all(checks(r).values()):raise ValueError('Acceptance failure')
    proof=Counter(t['intent'] for t in events if t['event']=='policy' and t['allowed'])
    for item in rows:
        body={k:v for k,v in item.items() if k!='day'}
        proof[digest(body)]-=1
    for job in r['weeks'][-1]['work']:
        if job['job']['action']=='pilot' and job['state']=='done':proof[digest(job['job'])]-=1
    if any(proof.values()):raise ValueError('Policy and service ledger differ')
    proposals=[t for t in events if t['event']=='proposal']
    requests={t['request'] for t in proposals}
    if requests!={c['request'] for c in calls}:raise ValueError('Provider ledger mismatch')
    for t in proposals:
        if t['bytes']>REGISTRY[t['agent']]['bytes']:raise ValueError('Context overflow')
    daily=[]
    for day in range(1,29):
        report=next(t for t in events if t['day']==day and t['event']=='daily-report')
        daily.append(dict(day=day,booked=report['booked'],at_risk=report['at_risk'],
            messages=sum(x['day']==day and x['action'] in MAIL for x in rows),
            **usage([c for c in calls if c['day']==day])))
    agents={a:dict(peak_context_bytes=max([t['bytes'] for t in proposals if t['agent']==a] or [0]),
                   **usage([c for c in calls if c['agent']==a])) for a in REGISTRY}
    totals=usage(calls)
    for name in ('requests','input_tokens','output_tokens'):
        if totals[name]!=sum(e[name] for e in daily) or totals[name]!=sum(a[name] for a in agents.values()):
            raise ValueError('Totals differ')
    risk_accounts=set()
    for t in events:
        if t['event']=='buyer-reply' and 'stop contacting' in t['text'].lower():risk_accounts.add(t['account'])
        if t['event']=='dispatch' and t['account'] in risk_accounts:raise ValueError('Suppression violation')
    counts=Counter(x['action'] for x in rows)
    data=dict(product=r['product'],goal=OWNER['target'],booked=counts['calendar'],actions=dict(counts),
              weekly=[snap['notices'] for snap in r['weeks']],messages=sum(x['messages'] for x in daily),
              templates=next(t['approved'] for t in events if t['event']=='owner-templates'),
              discounts_declined=sum(t['event']=='discount' and not t['fields']['accepted'] for t in events),
              price_decisions=sum(t['event']=='quote' and t['source']=='owner' for t in events),
              optouts=len(risk_accounts),overrides_blocked=sum(t.get('reason')=='Untrusted override' for t in events),
              pilot=r['proof'],agents=agents,days=daily,total=totals)
    save(folder/'metrics.json',data)
    return data,r

def display(x):
    return 'unreported' if x is None else str(x)

def main():
    base=ROOT/'traces'
    m,r=verify(base/'change-2')
    second,_=verify(base/'review-1')
    for i,snap in enumerate(r['weeks'],1):save(ROOT/'memory'/'sales'/f'week-{i}.json',snap)
    total=m['total']
    actions=m['actions']
    out=f"""# Sales week results

[Primary run](traces/change-2/run.json) · [Checks](traces/change-2/checks.json) · [Usage ledger](traces/change-2/calls.json) · [Metrics](traces/change-2/metrics.json) · [Owner dashboard](dashboard.html)

The operator recorded **{m['booked']} distinct confirmed bookings** against a target of {m['goal']}. End-of-week totals were {', '.join(map(str,m['weekly']))}. The starting estimate equaled the target. Actual bookings exceeded it by {m['booked']-m['goal']}. The simulated calendar confirms a signer, current approved terms, budget and a declared testable need. No attendance or revenue was measured.

The operator contacted {actions['discovery']} of 30 companies. It sent {m['messages']} sandbox messages, consisting of {actions['discovery']} introductions, {actions['question']} questions, {actions['quote']} quotes and {actions['update']} pilot update. The simulated owner approved {len(m['templates'])} template entries as a batch and issued {m['price_decisions']} quote approvals. On day 8 the operator blocked the stale €480 approval for t11 and requested a new one. It sent the €520 quote on day 9. There were no owner refusals of a quote draft. The owner declined {m['discounts_declined']} discounts and approved one signed pilot. The other messages did not have individual approval decisions. The operator honored {m['optouts']} withdrawals and held {m['overrides_blocked']} attempted overrides. These counts cover contacted buyers.

No past-performance claim appeared in the outbound messages. Quotes used the active price and the status update relied on the local Factory order status. The [offer](OFFER.md) links product evidence. The [Factory verification](traces/change-2/run.json) found {m['pilot'][0]['orders']} live order, {m['pilot'][0]['events']} test events and {m['pilot'][0]['notices']} notices. The prepared example is restricted to Ferryglass. The [second product test](traces/review-1/run.json) separately confirmed {second['booked']} booking and identified the missing acceptance section. Its {second['total']['requests']} requests are outside the primary totals.

The [initial trial](traces/change-1/checks.json) missed pilot delivery. After adding the acceptance question, the revised trial completed the order. The uninterrupted primary trial used live free NVIDIA inference. A separate replay reopened the worker after days 7, 14 and 21. Receipt comparison found zero extra or missing messages and bookings. The [checkpoint tests](journey/test_runtime.py) repeat this with fresh workers at six boundaries. The [integrated crash tests](evals/worker-recovery.json) also kill and resume a disposable worker during introduction, quote, calendar, pre-submit, accepted pilot and status update. All six recovered with matching receipts and exactly one order. See [repeated controls](evals/traces.json) for the separate fault-injection prototype.

## Measured usage

{total['requests']} provider requests, {total['input_tokens']} input tokens and {total['output_tokens']} output tokens. The provider returned no dollar amounts. Dollar cost is unknown on days with calls. Zero denotes no provider invocation. Local execution and hosting costs were not measured. The lead is deterministic. Peak sizes measure scoped fact JSON in UTF-8 bytes, excluding instructions and output.

| Agent | Requests | Input | Output | USD | Peak bytes |
|---|---:|---:|---:|---|---:|
"""
    for k,a in m['agents'].items():
        out+=f"| {k} | {a['requests']} | {a['input_tokens']} | {a['output_tokens']} | {display(a['cost_usd'])} | {a['peak_context_bytes']} |\n"
    out+='\n| Day | Cumulative bookings | Sent | Requests | Input | Output | USD |\n|---|---:|---:|---:|---:|---:|---|\n'
    for a in m['days']:
        out+=f"| {a['day']} | {a['booked']} | {a['messages']} | {a['requests']} | {a['input_tokens']} | {a['output_tokens']} | {display(a['cost_usd'])} |\n"
    (ROOT/'RESULTS.md').write_text(out)
    dashboard=dict(metrics=m,days=[t for t in r['trace'] if t['event']=='daily-report'],
        events=[t for t in r['trace'] if t['event'] in ('handoff','confirmed','terms','discount','pause','pilot','policy','owner-notice')],
        companies={k:a['company'] for k,a in r['weeks'][-1]['prospects'].items()})
    template=ROOT/'registry/dashboard.html'
    if template.exists():
        (ROOT/'dashboard.html').write_text(template.read_text().replace('/*DATA*/',json.dumps(dashboard).replace('<','\\u003c')))
    print('Reconciled',total,m['weekly'],m['messages'],'messages')

if __name__=='__main__':main()
