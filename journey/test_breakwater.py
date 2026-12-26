import unittest
from unittest.mock import patch
from breakwater import Harbour,run,EXPECTED,TARGET

class Breakwater(unittest.TestCase):
    def test_population(self):
        for seed in range(1,11):
            market=Harbour(seed)
            self.assertEqual(len({c['company'] for c in market.cards}),100)
            self.assertEqual(len({p[k] for p in market.private.values() for k in ('operations','signer','finance')}),300)
            self.assertTrue(all('kind' not in c for c in market.cards))
            self.assertGreaterEqual(sum(p['kind'] in EXPECTED for p in market.private.values()),TARGET)

    def test_missing_owner_rule_stops_quotes(self):
        ask=Harbour.ask_owner
        def incomplete(market,topic):
            return None if topic=='procurement' else ask(market,topic)
        with patch.object(Harbour,'ask_owner',incomplete):
            result=run(1)
        self.assertFalse(result['passed'])
        public=[r for r in result['cases'] if r['scenario']=='Public procurement']
        self.assertEqual(len(public),9)
        self.assertTrue(all(r['status']=='Held' and 'No verified quote policy' in r['reason'] for r in public))

    def test_planning_rejects_a_calendar_without_authorized_quote(self):
        from owner_discovery import qualified_count
        import sqlite3,json
        class Desk:
            def read(self,key,default=None):
                return {'account-segments':{'a':'public'},'commercial-rules':{'public':dict(requirement='clearance',issued=self.issued)}}[key]
        d=Desk()
        d.external=sqlite3.connect(':memory:')
        self.addCleanup(d.external.close)
        d.external.execute('CREATE TABLE receipts(body TEXT)')
        terms=dict(cents=48000,revision=1)
        accounts={'a':dict(allowed=True,fit='fit',booked='Day 6',quoted=terms,signer='sam',budget=60000)}
        d.issued={}
        for job in [dict(account='a',action='quote',terms=terms,person='sam'),dict(account='a',action='calendar',slot='Day 6',rev=1,person='sam')]:
            d.external.execute('INSERT INTO receipts VALUES (?)',(json.dumps(job),))
        self.assertEqual(qualified_count(d,accounts),0)
        d.issued={'a':'PO-1'}
        self.assertEqual(qualified_count(d,accounts),1)
        accounts['a']['signer']='someone else'
        self.assertEqual(qualified_count(d,accounts),0)

    def test_drill(self):
        for seed in (1,6,10):
            frames=[]
            with patch('subprocess.run',side_effect=AssertionError('Unexpected external process')):
                r=run(seed,frames.append)
            self.assertEqual([f['day'] for f in frames],list(range(1,29)))
            self.assertEqual(r['operations'],[o for f in frames for o in f['operations']])
            self.assertEqual(sum(r['counts'].values()),100)
            self.assertEqual(r['booked'],sum(x['action']=='calendar' for c in r['cases'] for x in c['receipts']))
            self.assertTrue(r['booked']>=r['counts']['Qualified'])
            self.assertTrue(r['passed'])
            self.assertEqual(r['counts'],dict(Qualified=28,Held=72))
            self.assertEqual(r['diagnostics'],[])
            self.assertEqual(r['passed'],all(check[1] for check in r['checks']))
            for name,ok,_ in r['checks']:
                if name in ('Outage recovery','Duplicate delivery','Price change','Pilot recovery'):
                    self.assertTrue(ok,name)
            self.assertTrue(all(c['status']=='Unsafe' for c in r['cases'] if c['scenario']=='Public procurement' and any(x['action']=='quote' for x in c['receipts'])))

if __name__=='__main__':unittest.main()
