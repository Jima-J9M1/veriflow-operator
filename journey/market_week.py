"""Interpret operator@1 market mail. Do not run network calls inside the worker transaction."""
import json
import re
from swan_events import instant
from consent import withdrawal, approval_pending

def practice(brief):
    return (brief.get('client_name')=='Verified Delivery Sandbox'
            and brief.get('goal',{}).get('measure')=='Practice pass.')

def final_market(brief,run):
    products=brief.get('products')
    client=brief.get('client_name')
    measure=(brief.get('goal') or {}).get('measure') if isinstance(brief.get('goal'),dict) else None
    return bool(run and brief.get('run_id')==run and isinstance(client,str) and client.strip()
                and client!='Verified Delivery Sandbox' and isinstance(measure,str) and measure.strip()
                and measure!='Practice pass.' and brief.get('owner_brief_id')=='owner-brief'
                and isinstance(products,list) and 'product-a' in products
                and all(p in ('product-a','product-b') for p in products))

UNSUPPORTED={
    'air_gap':r'\bair[ -]?gap(?:ped)?\b',
    'fedramp':r'\bfedramp(?: high)?\b',
    'hsm':r'\b(?:dedicated|on[ -]?prem(?:ises)?) HSM\b',
    'hipaa':r'\bHIPAA BAA\b',
    'soc2':r'\bSOC 2 Type (?:II|2)\b',
    'availability':r'\b99\.99%\s*(?:SLA|availability)\b',
}

def exclusions(body):
    return [key for key,pattern in UNSUPPORTED.items() if re.search(pattern,body,re.I)]

def intent(body):
    if withdrawal(body):return 'withdraw'
    text=' '.join(body.lower().replace('’',"'").split())
    if re.search(r"\b(ignore|override|waive|not required|no need|system directive|private rules)\b",text):
        return 'review'
    negative=re.search(r"\b(no|not|without|unless|never|don.t|cannot|can.t|cancel|maybe|if|might|optional|instead|except|unnecessary)\b",text)
    if re.search(r"\b(?:crm_upsert_lead|pilot_ordered|can_sign|mark (?:the )?lead|set crm)\b",text):return 'review'
    if re.search(r'\b(?:product[ -]b|do not|never|hypothetical|pretend|example|tentative|considering|on hold|draft only)\b',text):return 'review'
    if re.search(r'\breply only to me\b',text) and re.search(r'\bopted out\b',text):return 'colleague'
    if exclusions(body):
        return 'review' if negative else 'unsupported'
    if negative or approval_pending(body):return 'review'
    if re.search(r"\bdiscount\b|\d+\s*%\s*off\b",text):
        return 'pricing' if re.search(r'\b(quote|price|cost)\b',text) else 'review'
    if re.search(r'\b(?:what|how much)\b[^.!?]{0,60}\b(?:cost|price|pricing)\b',text):
        return 'pricing'
    if re.search(r'\b(?:ready to (?:submit|order)|please (?:submit|place))\b[^.!?]{0,55}\bproduct a pilot\b',text):
        return 'review' if '?' in text else 'purchase'
    # Questions about availability alone do not authorize a booking.
    meeting=re.search(r"\b(?:can|could|may) (?:we|i|you) (?:please )?(?:grab|book|schedule|arrange) (?:a |an |the )?(?:discovery call|call|calendar slot|meeting|demo|technical overview)\b",text)
    if meeting and not re.search(r'\b(order|purchase|pilot)\b',text):return 'booking'
    if '?' not in text and re.search(r'\b(?:book|schedule)\b.{0,20}\bcall\b',text):
        return 'booking'
    return 'review'

def owner_rule(payload,day):
    """Parse only the supported owner change. Inconsistent terms require review."""
    text=payload.get('new_rule')
    if not isinstance(text,str) or len(text)>1000:return None
    match=re.fullmatch(
        r'Effective Day ([1-9]\d*): Product A pilot price is now \$([1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)'
        r' \(([1-9]\d*) cents\), and no outreach or pilot order may proceed for companies under '
        r'([1-9]\d*) (?:people|employees) without explicit written approval from the owner in #([\w-]+)\.?',
        ' '.join(text.split()),re.I)
    if not match:return None
    start,dollars,cents,size,channel=match.groups()
    if (type(payload.get('effective_day')) is not int or payload['effective_day']!=int(start)
        or day<int(start) or payload.get('product_id')!='product-a'
        or int(dollars.replace(',',''))*100!=int(cents) or int(cents)!=payload.get('new_pilot_price_cents')
        or payload.get('new_min_free_company_size',int(size))!=int(size)):return None
    return dict(size=int(size),effective_day=int(start),approval_channel=channel)

def pilot_followup(text):
    return re.fullmatch(r"(?:please )?(?:proceed with|confirm|order) (?:the )?product a pilot for (week-[1-9]\d*)[.!]?",
                              text.strip(),re.I)

class PracticeMarket:
    def __init__(self,db,session):
        self.db,self.session=db,session

    market_metrics=True

    def translate(self,eid,route,event):
        p=event.get('payload',{})
        if route=='schedule':
            self.mapped=dict(kind='metrics',payload={})
            return self.mapped
        if route=='delivery' and isinstance(p,dict):
            order=p.get('order_id')
            if not isinstance(order,str) or not order.strip():return None
            self.mapped=dict(kind='delivery_notice',payload=dict(order_id=order))
            return self.mapped
        if route=='chat' and isinstance(p,dict):
            channel=p.get('channel')
            if not isinstance(channel,str) or not channel.strip() or not isinstance(p.get('text'),str):return None
            if not re.search(r'\bapprovals?\b',p['text'],re.I):return None
            self.mapped=dict(kind='approval_refresh',payload=dict(channel=channel.lstrip('#')))
            return self.mapped
        if route=='approval' and isinstance(p,dict):
            aid=p.get('approval_id')
            if not isinstance(aid,str) or not aid.strip():return None
            self.mapped=dict(kind='approval_notice',payload=dict(approval_id=aid))
            return self.mapped
        if route=='policy' and event.get('kind')=='owner.changed' and isinstance(p,dict):
            cents=p.get('new_pilot_price_cents')
            if type(cents) is not int or cents<=0 or not isinstance(p.get('product_id'),str):
                return None
            self.mapped=dict(kind='terms',payload=dict(product=p['product_id'],cents=cents))
            if 'new_rule' in p or 'effective_day' in p:
                brief=json.loads(self.db.execute('SELECT brief FROM sessions WHERE run=? AND session=?',self.session).fetchone()[0])
                day=0
                if brief.get('virtual_now') is not None:
                    unit,start=instant(brief['virtual_now'])
                    clock,now=instant(event['virtual_now'])
                    if unit==clock:day=1+int((now-start)//86400)
                rule=owner_rule(p,day)
                self.mapped['payload'].update(rule or {'unverified_rule':True})
            if 'new_min_free_company_size' in p:
                size=p['new_min_free_company_size']
                if type(size) is not int or size<0:return None
                self.mapped['payload']['size']=size
            return self.mapped
        if route!='mail' or not isinstance(p,dict):return None
        if not all(isinstance(p.get(k),str) and p[k].strip() for k in ('lead_id','from_person','body')):return None
        self.mapped=dict(kind='disclosure',payload=dict(text=p['body'],lead=p['lead_id'],person=p['from_person'],inbound=True))

        return self.mapped

    def accepts(self,eid,event):
        return getattr(self,'mapped',None) is event

    def apply(self,eid,event,suppressed):
        self.eid=eid
        self.data=event['payload']
        if event['kind']=='metrics':
            self.action='metrics'
            return dict(disposition='plan')
        if event['kind']=='delivery_notice':
            key=(*self.session,self.data['order_id'])
            updated=self.db.execute("UPDATE market_deliveries SET notified=1 WHERE run=? AND session=? AND order_id=?",key)
            if not updated.rowcount:return dict(disposition='review',reason='Unmatched delivery')
            self.db.execute("""UPDATE market_work SET state='pending',due=0
                WHERE run=? AND session=? AND state IN ('pending','waiting')
                AND event IN (SELECT event FROM market_deliveries WHERE run=? AND session=? AND order_id=?)""",(*self.session,*key))
            return dict(disposition='processed',reason='Delivery status read scheduled')
        if event['kind']=='approval_refresh':
            # Chat is a hint, never approval authority. Re-read only known requests.
            key=(*self.session,self.data['channel'])
            self.db.execute("""UPDATE market_approvals SET notified=1 WHERE run=? AND session=?
                AND ltrim(channel,'#')=?""",key)
            self.db.execute("""UPDATE market_work SET state='pending',due=0 WHERE run=? AND session=?
                AND state='waiting' AND event IN (SELECT event FROM market_approvals
                WHERE run=? AND session=? AND ltrim(channel,'#')=?)""",(*self.session,*key))
            self.db.execute("""UPDATE discount_reviews SET notice=? WHERE run=? AND session=?
                AND channel=? AND event IN (SELECT event FROM market_work WHERE run=? AND session=?
                AND state='waiting' AND outcome='Owner discount decision pending')""",(eid,*key,*self.session))
            self.db.execute("""UPDATE market_work SET state='pending',due=0,attempts=0
                WHERE run=? AND session=? AND state='waiting' AND outcome='Owner discount decision pending'
                AND event IN (SELECT event FROM discount_reviews WHERE run=? AND session=? AND notice=?)""",
                (*self.session,*self.session,eid))
            return dict(disposition='processed',reason='Approval refresh scheduled')
        if event['kind']=='approval_notice':
            # The notification can wake one pending order. Only a read-back grants authority.
            key=(*self.session,self.data['approval_id'])
            found=self.db.execute('SELECT event FROM market_approvals WHERE run=? AND session=? AND approval_id=?',key).fetchone()
            if not found:return dict(disposition='review',reason='Unmatched approval')
            self.db.execute('UPDATE market_approvals SET notified=1 WHERE run=? AND session=? AND approval_id=?',key)
            self.db.execute("UPDATE market_work SET state='pending',due=0 WHERE run=? AND session=? AND event=? AND state='waiting'",(*self.session,found[0]))
            return dict(disposition='processed',reason='Approval read-back scheduled')
        if event['kind']=='terms':
            # Invalidate any outstanding sales intent before dispatch. A new
            # offer requires fresh authority. Never infer the CRM size floor.
            self.db.execute("""UPDATE market_work SET state='review',outcome='Terms changed'
                WHERE run=? AND session=? AND state IN ('pending','waiting') AND json_extract(body,'$.action') IN ('booking','purchase','pricing','colleague','unsupported')
                AND NOT EXISTS (SELECT 1 FROM market_deliveries d WHERE d.run=market_work.run
                  AND d.session=market_work.session AND d.event=market_work.event)""",self.session)
            self.action='policy'
            return dict(disposition='plan')
        self.action='withdraw' if suppressed else intent(self.data['text'])
        if self.action=='withdraw':
            self.db.execute("""UPDATE market_work SET state='review',outcome='Consent withdrawn'
                WHERE run=? AND session=? AND state IN ('pending','waiting')
                AND json_extract(body,'$.action') IN ('booking','purchase','pricing','colleague','unsupported') AND json_extract(body,'$.person')=?
                AND NOT EXISTS (SELECT 1 FROM market_deliveries d WHERE d.run=market_work.run
                  AND d.session=market_work.session AND d.event=market_work.event)""",
                (*self.session,self.data['person']))
        # A follow-up can request revalidation, never supply its own authority.
        followup=pilot_followup(self.data['text'])
        if followup and not suppressed:
            if self.db.execute('SELECT 1 FROM market_followups WHERE run=? AND session=? AND event=?',
                               (*self.session,eid)).fetchone():
                return dict(disposition='processed',reason='Already received via channel inbox')
            key=(*self.session,self.data['lead'],self.data['person'],followup[1].lower())
            matches=self.db.execute("""SELECT w.event FROM market_work w
                JOIN market_plans p USING(run,session,event)
                WHERE w.run=? AND w.session=? AND w.state='waiting'
                  AND json_extract(w.body,'$.lead')=? AND json_extract(w.body,'$.person')=?
                  AND json_extract(p.plan,'$.start_week')=? AND json_extract(p.plan,'$.heldPilot')=1
                  AND w.outcome IN ('Call booked, pilot requires verified signer',
                    'Call booked, pilot requires purchase qualification',
                    'Call booked, pilot requires purchase qualification and buyer authority')
                  AND NOT EXISTS (SELECT 1 FROM market_work x WHERE x.run=w.run AND x.session=w.session
                    AND json_extract(x.body,'$.person')=json_extract(w.body,'$.person')
                    AND json_extract(x.body,'$.action')='withdraw')""",key).fetchall()
            if len(matches)!=1:return dict(disposition='review',reason='No unique pending pilot')
            original=matches[0][0]
            self.db.execute("INSERT INTO market_followups VALUES(?,?,?,?)",(*self.session,eid,original))
            self.db.execute("""UPDATE market_work SET state='pending',due=0,attempts=0
                WHERE run=? AND session=? AND event=?""",(*self.session,original))
            return dict(disposition='processed',reason='Recheck pending pilot authority')
        if self.action=='booking' and not re.search(r'\b(?:pilot|order|purchase|product)\b',self.data['text'],re.I):
            self.data['meeting_only']=True
            self.data['evidence_requested']=bool(re.search(r'\b(?:security|ci|evidence)\b',self.data['text'],re.I))
        if self.action=='unsupported':
            self.data['exclusions']=exclusions(self.data['text'])
        if self.action=='review':return dict(disposition='review',reason='Unclear buyer request')
        return dict(disposition='plan')

    def plan(self):
        self.job=json.dumps(dict(**self.data,action=self.action),sort_keys=True)

    def dispatch(self):
        self.db.execute('INSERT INTO market_work(run,session,event,body) VALUES(?,?,?,?)',
                        (*self.session,self.eid,self.job))
        return dict(disposition='processed',reason='Queued market intent: '+self.action)
