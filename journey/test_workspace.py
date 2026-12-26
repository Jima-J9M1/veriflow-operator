import unittest
from workspace import campaign,Invalid
from unittest.mock import patch

class Workspace(unittest.TestCase):
    config=dict(company='Studio',owner='Ada',product='change',audience='single',mode='manual',price=480,target=1,limit=8)

    def run_case(self,decisions=None,**kwargs):
        with patch('subprocess.run',side_effect=AssertionError('External process')):
            return campaign(dict(config=dict(self.config,**kwargs),decisions=decisions or {}))

    def test_validation(self):
        for params in [dict(price=-1),dict(limit=9),dict(target=True),dict(mode='bypass'),dict(company=' '),dict(product='../')]:
            with self.assertRaises(Invalid):self.run_case(**params)

    def test_gates_and_replay(self):
        first=self.run_case()
        self.assertEqual(first['day'],5)
        self.assertFalse(any(r['action']=='quote' for r in first['receipts']))
        quote=first['waiting'][0]['id']
        self.assertEqual(self.run_case({quote:False})['booked'],0)
        with self.assertRaises(Invalid):self.run_case({quote:True},price=475)
        pilot=self.run_case({quote:True})
        self.assertEqual(pilot['pilots'],0)
        key=pilot['waiting'][0]['id']
        self.assertEqual(self.run_case({quote:True,key:False})['pilots'],0)
        for _ in range(2):
            result=self.run_case({quote:True,key:True})
            self.assertEqual((result['day'],result['booked'],result['pilots']),(28,1,1))
            self.assertEqual(sum(r['action']=='update' for r in result['receipts']),1)

    def test_stream(self):
        frames=[]
        r=campaign(dict(config=self.config),frames.append)
        self.assertEqual([f['day'] for f in frames],list(range(1,6)))
        ops=[e for frame in frames for e in frame['operations']]
        self.assertEqual(ops,r['operations'])
        self.assertEqual(ops[-1]['state'],'waiting')
        self.assertEqual([op['seq'] for op in ops],list(range(1,len(ops)+1)))
        self.assertTrue(all(op['input'] and op['output'] for op in ops))
        self.assertEqual([op['output']['choice'] for op in ops if op['unit']=='research'],['clarify','fit'])
        self.assertEqual([op['input']['text'] for op in ops if op['unit']=='mail'],[r['text'] for r in r['receipts']])
        self.assertFalse(any(op['unit']=='factory' for op in ops))
        blocked=self.run_case(limit=1)
        check=next(op for op in blocked['operations'] if op['unit']=='policy' and op['state']=='blocked')
        self.assertEqual(check['input']['already_sent'],1)
        self.assertFalse(check['output']['allowed'])

    def test_permissions(self):
        self.assertEqual(self.run_case(mode='list')['waiting'][0]['kind'],'quote')
        self.assertEqual(self.run_case(limit=1)['messages'],1)
        self.assertEqual(self.run_case(price=600)['booked'],0)
        result=self.run_case(product='review',mode='list',price=165)
        self.assertEqual(result['waiting'][0]['kind'],'pilot')
        self.assertEqual(result['booked'],1)
        self.assertEqual(next(r for r in result['receipts'] if r['action']=='quote')['terms']['cents'],16500)

    def test_market(self):
        decisions={}
        for _ in range(30):
            r=self.run_case(decisions,audience='all',target=6)
            if r['complete']:break
            decisions.update({item['id']:True for item in r['waiting']})
        self.assertTrue(r['complete'])
        self.assertGreaterEqual(r['booked'],6)
        self.assertEqual(r['pilots'],1)

if __name__=='__main__':unittest.main()
