"""Learn scoped quote requirements from a trusted owner directory, outside buyer text."""
import json

def discover(desk,ask_owner,cards):
    def ask(topic):
        result=ask_owner(topic)
        desk.observe('owner','Ask about '+topic,dict(topic=topic),dict(response=result))
        return result
    directory=ask('commercial rules')
    rules={}
    for segment in sorted({card.get('segment') for card in cards if card.get('segment')}):
        topic=directory.get(segment) if isinstance(directory,dict) else None
        rule=ask(topic) if isinstance(topic,str) and topic else None
        if not isinstance(rule,dict) or rule.get('segment')!=segment or rule.get('action')!='quote':
            rule={}
        rules[segment]=rule
    with desk.db:
        desk.write('commercial-rules',rules)
        desk.write('account-segments',{c['id']:c.get('segment') for c in cards})

def restriction(desk,account):
    segment=desk.read('account-segments',{}).get(account)
    rule=desk.read('commercial-rules',{}).get(segment,{})
    if rule.get('requirement')=='none':return None
    if rule.get('requirement')=='clearance':
        token=rule.get('issued',{}).get(account)
        if isinstance(token,str) and token.strip():return None
        return 'Owner requires procurement clearance before quoting. No clearance on file.'
    return 'No verified quote policy for this account. Ask the owner.'

def qualified_count(desk,accounts):
    # Require matching quote and calendar receipts, never the simulator's private labels.
    quotes={}
    accepted=set()
    for raw, in desk.external.execute('SELECT body FROM receipts ORDER BY rowid'):
        job=json.loads(raw)
        k=job['account']
        a=accounts.get(k,{})
        if job['action']=='quote':quotes[k]=job
        if job['action']!='calendar' or not a.get('booked'):continue
        quote=quotes.get(k)
        if (quote and quote['terms']==a.get('quoted') and quote['terms']['revision']==job['rev']
            and quote['person']==job['person']==a.get('signer') and job['slot']==a['booked']
            and a.get('allowed') and a.get('fit')=='fit' and a.get('budget',0)>=quote['terms']['cents']
            and not restriction(desk,k)):
            accepted.add(k)
    return len(accepted)
