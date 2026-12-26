"""Checks for cross-campaign learning. No provider access."""
import tempfile
import unittest
from pathlib import Path
from business_memory import Memory,LearningPlanner,StagedPlanner
from discovery import QUESTIONS,DiscoveryDesk
from planner import Goal

def evidence(base,brief):
    return dict(small=dict(scope=base,brief=brief),large=dict(scope={},brief={}))

class MemoryTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.terms=dict(revision=1,cents=52000)
        self.m=self.open()

    def open(self,owner='Meri',product='change',terms=None,templates=None):
        db=Memory(self.root/'learning.db',owner,product,terms or self.terms,templates or QUESTIONS)
        self.addCleanup(db.close)
        return db

    def learn(self):
        self.m.commit(self.m.begin(1),evidence({'review':4},{'booked':4}))
        return self.m.begin(2)

    def test_insufficient(self):
        self.m.commit(self.m.begin(1),evidence({'review':3},{'booked':3}))
        self.assertEqual(self.m.begin(2)['choices']['small']['action'],'scope')

    def test_scope_and_restart(self):
        plan=self.learn()
        self.assertEqual(plan,self.open().begin(2))
        self.assertEqual(plan['choices']['small']['action'],'brief')
        self.assertEqual(plan['choices']['large']['action'],'scope')
        for m in (self.open(owner='Other'),self.open(product='review'),
                  self.open(terms=dict(revision=2,cents=52000)),
                  self.open(templates=dict(QUESTIONS,brief='Other'))):
            self.assertEqual(m.history(),[])

    def test_exactly_once(self):
        plan=self.m.begin(1)
        for _ in range(2):self.m.commit(plan,evidence({},{}))
        self.assertEqual(len(self.m.history()),1)
        with self.assertRaises(ValueError):self.m.commit(plan,evidence({'review':1},{}))
        with self.assertRaises(ValueError):self.m.begin(3)

    def test_no_raw_data(self):
        for row in ({'buyer-email':1},{'booked':'name'},{'price':-1},{'review':True}):
            with self.assertRaises(ValueError):self.m.commit(self.m.begin(1),evidence({},row))
        self.assertFalse(self.m.history())

    def test_tamper(self):
        plan=self.m.begin(1)
        plan['choices']['small']['action']='brief'
        with self.assertRaises(ValueError):self.m.commit(plan,evidence({},{}))

    def test_withdrawal_veto(self):
        self.m.commit(self.m.begin(1),evidence({'review':6},{'booked':5,'withdrawn':1}))
        self.assertEqual(self.m.begin(2)['choices']['small']['action'],'scope')

    def test_rollback_persists(self):
        plan=self.learn()
        self.m.commit(plan,evidence({},dict(withdrawn=2)))
        rollback=self.m.begin(3)
        self.assertEqual(rollback['choices']['small']['reason'],'rollback after decline')
        self.m.commit(rollback,evidence(dict(review=4),{}))
        self.assertEqual(self.m.begin(4)['choices']['small']['action'],'scope')

    def test_silence_and_stale_scope(self):
        plan=self.learn()
        d=DiscoveryDesk(self.root)
        self.addCleanup(d.close)
        d.event(8,'terms','owner','campaign','terms',**self.terms)
        cards=[dict(id=k,size=8) for k in 'abc']
        p=StagedPlanner(d,cards,Goal(),plan,owner='Meri',product='change')
        with d.db:
            d.write('approved_questions',QUESTIONS)
            for k in 'abc':
                d.write(k,dict(allowed=True,signer=k,person=k,opened=8))
            self.assertEqual(p.opening('a'),'brief')
            self.assertEqual(p.opening('b'),'brief')
            self.assertIsNone(p.next_question('c',d.read('c'),8))
            d.day=10
            self.assertIsNotNone(p.next_question('c',d.read('c'),10))
            self.assertEqual(p.opening('c'),'scope')
            d.write('terms',dict(revision=2,cents=55000))
            self.assertFalse(p.applicable())

    def test_revoke_before_dispatch(self):
        plan=self.learn()
        d=DiscoveryDesk(self.root)
        self.addCleanup(d.close)
        d.event(8,'terms','owner','campaign','terms',**self.terms)
        with d.db:
            d.write('approved_questions',QUESTIONS)
            d.write('a',dict(allowed=True,signer='buyer',person='buyer',opened=8))
            p=LearningPlanner(d,[dict(id='a',size=8)],Goal(),plan,owner="Meri",product="change")
            p.ask('a',d.read('a'),'ask/scope')
            d.write('approved_questions',dict(QUESTIONS,brief='withdrawn'))
        d.drain()
        self.assertFalse(d.external.execute('SELECT 1 FROM receipts').fetchone())

if __name__=='__main__':unittest.main()
