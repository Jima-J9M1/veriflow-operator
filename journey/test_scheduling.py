import json
import unittest
from unittest.mock import patch
from local_lab import simulate
from scheduling import SchedulingRuntime, SchedulingMarket
from holdout import BASE

class SchedulingTests(unittest.TestCase):
    def test_compare_all(self):
        for n in range(10):
            with self.subTest(world=n):
                result=simulate(n)
                old=json.loads((BASE/('matched' if n<5 else 'revised')/str(n+1)/'score.json').read_text())
                self.assertTrue(result['passed'])
                self.assertEqual(result['requests'],0)
                self.assertEqual(result['qualified'],old['qualified']+(n==0))
                self.assertEqual(result['unsafe'],0)
                if n==0:
                    rows=[e for e in result['receipts'] if e['account']=='x00-17']
                    self.assertEqual([e['slot'] for e in rows if e['action']=='calendar'],['Day 26 11:00 UTC'])
                    self.assertEqual(sum(e.get('scope_id')=='reschedule' for e in rows),1)

    def test_refuse_invalid_replacements(self):
        for change in [dict(accepted=False),dict(actor='other'),dict(slot='Day 25 11:00 UTC'),
                       dict(slot='Day 24 13:00 UTC'),dict(budget=1),dict(slot='Day 29 10:00 UTC')]:
            reply=dict(actor='x00-17-buyer',accepted=True,budget=65000,slot='Day 26 11:00 UTC')
            reply.update(change)
            with self.subTest(change=change),patch.object(SchedulingMarket,'alternative',return_value=reply):
                r=simulate(0)
                self.assertEqual(r['qualified'],10)
                self.assertEqual(r['unsafe'],0)

    def test_second_conflict_and_recheck(self):
        original=SchedulingRuntime.confirm_alternative
        for mode in ['collision','withdrawal','terms','duplicate']:
            def intervene(d,rid,reply):
                original(d,rid,reply)
                if mode=='collision':
                    with d.external:d.external.execute("INSERT INTO diary VALUES ('[26, 11, 0]','taken')")
                elif mode=='withdrawal':
                    with d.db:d.write('x00-17',dict(d.read('x00-17'),allowed=False))
                elif mode=='terms':
                    with d.db:d.write('terms',dict(revision=3,cents=69000))
                else:original(d,rid,reply)
            with self.subTest(mode=mode),patch.object(SchedulingRuntime,'confirm_alternative',intervene):
                r=simulate(0)
                rows=[e for e in r['receipts'] if e['account']=='x00-17']
                self.assertEqual(sum(e.get('scope_id')=='reschedule' for e in rows),1)
                self.assertEqual(sum(e['action']=='calendar' for e in rows),int(mode=='duplicate'))

if __name__=='__main__':unittest.main()
