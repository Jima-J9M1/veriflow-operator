"""Planning tests use public cards and simulated disclosures only."""
import tempfile
import unittest
from pathlib import Path
from desk import Operator
from planner import Planner,Goal,INTRO

class Planning(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.d=Operator(Path(temp.name))
        self.addCleanup(self.d.close)
        self.cards=[dict(id=k,lead=k+'-eng',company=k) for k in 'abcdef']
        self.p=Planner(self.d,self.cards)
        with self.d.db:self.d.write('approved_intro',INTRO)
        self.d.event(20,'terms','owner','campaign','terms',revision=2,cents=52000)

    def seed(self,k,**extra):
        a=dict(person=k,allowed=True,fit='fit',budget=60000,opened=1)
        with self.d.db:self.d.write(k,dict(a,**extra))

    def test_priority_and_gates(self):
        self.seed('a',requested=True)
        self.seed('b',waiting_until=20,due=20)
        self.seed('c',requested=True,quoted=dict(revision=1,cents=48000))
        self.seed('d',review=True)
        self.seed('e',requested=True,budget=51000)
        self.assertEqual([t['account'] for t in self.p.plan(20)['selected']],list('cbaf'))

    def test_stop_after_plan(self):
        plan=self.p.plan(20)
        self.d.event(20,'stop','mail','a','stop')
        self.p.execute(plan)
        self.assertEqual(self.d.external.execute('SELECT COUNT(*) FROM receipts').fetchone()[0],3)
        self.assertFalse(self.d.read('a')['allowed'])

    def test_pause_after_plan(self):
        plan=self.p.plan(20)
        self.d.event(20,'pause','owner','campaign','pause',value=True)
        self.p.execute(plan)
        self.assertFalse(self.d.read('a'))

    def test_reprice_after_plan(self):
        self.seed('a',requested=True)
        plan=self.p.plan(20)
        self.d.event(20,'replace','owner','campaign','terms',revision=3,cents=62000)
        self.p.execute(plan)
        self.assertIsNone(self.d.read('approval/a'))

    def test_pending_request_survives_replanning_until_terms_change(self):
        self.seed('a',requested=True)
        p=Planner(self.d,self.cards[:1])
        p.execute(p.plan(20))
        original=dict(day=20,terms=dict(revision=2,cents=52000))
        self.assertEqual(self.d.read('approval/a'),original)
        self.d.event(21,'same','owner','campaign','terms',revision=2,cents=52000)
        self.assertEqual(p.plan(21)['queue'],[])
        self.assertEqual(self.d.read('approval/a'),original)
        for day,revision,cents in [(22,3,52000),(23,4,55000),(24,5,65000)]:
            self.d.event(day,str(day),'owner','campaign','terms',revision=revision,cents=cents)
            self.assertIsNone(self.d.read('approval/a'))
            p.execute(p.plan(day))
            expected=dict(day=day,terms=dict(revision=revision,cents=cents)) if cents<=60000 else None
            self.assertEqual(self.d.read('approval/a'),expected)

    def test_saved_plan_preserves_existing_request(self):
        self.seed('a',requested=True)
        plan=self.p.plan(20)
        prior=dict(day=19,terms=plan['terms'])
        with self.d.db:self.d.write('approval/a',prior)
        self.p.execute(plan)
        self.assertEqual(self.d.read('approval/a'),prior)

    def test_goal_does_not_cancel_promises(self):
        self.seed('a',booked='Day 21 10:00 UTC')
        self.seed('b',waiting_until=20,due=20)
        p=Planner(self.d,self.cards,Goal(target=1))
        self.assertEqual([t['action'] for t in p.plan(20)['selected']],['resume'])

    def test_declined_template(self):
        plan=self.p.plan(20)
        with self.d.db:self.d.write('approved_intro',None)
        self.p.execute(plan)
        self.assertFalse(self.d.external.execute('SELECT 1 FROM receipts').fetchone())

    def test_altered_plan(self):
        plan=self.p.plan(20)
        plan['selected'].clear()
        with self.assertRaises(ValueError):self.p.execute(plan)

if __name__=='__main__':unittest.main()
