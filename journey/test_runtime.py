"""Integrated controls, recovery, evidence and retention."""
from pathlib import Path
from copy import deepcopy
import tempfile
import json
import unittest
from runtime import Runtime
from sales import Cycle,Meter,ROOT,OWNER,checks
from retention import compact,forget
from channels import review
from intelligence import Hold, REGISTRY, validate, prompt
from unittest.mock import patch
from planner import INTRO

class NoModels:
    def predict(self,*args):raise AssertionError('Unexpected inference')

class Controls(unittest.TestCase):
    def setUp(self):
        work=tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.path=Path(work.name)
        self.owner=deepcopy(OWNER)
        self.d=Runtime(self.path,'change',NoModels(),self.owner)
        self.addCleanup(self.d.close)
        self.d.event(1,'terms','owner','campaign','terms',revision=1,cents=48000)

    def enqueue(self,k='a'):
        with self.d.db:
            self.d.write(k,dict(person='secret-'+k,allowed=True,due=22))
            self.d.stage(k,'discovery',text=INTRO)

    def count(self):
        return self.d.external.execute('SELECT COUNT(*) FROM receipts').fetchone()[0]

    def test_new_specialist(self):
        alias=dict(REGISTRY['conversation'],version=2,instructions='Classify a sandbox response.')
        with patch.dict(REGISTRY,{'inbound2':alias}):
            self.assertIn(alias['instructions'],prompt('inbound2',dict(text='Stop'))[0]['content'])
            self.assertEqual(validate('inbound2',dict(text='Stop'),dict(choice='stop',evidence='Stop',day=None))['choice'],'stop')
            with self.assertRaises(Hold):
                validate('inbound2',dict(text='Stop'),dict(choice='stop'))

    def test_switch_and_reopen(self):
        self.enqueue()
        self.d.switch.touch()
        self.d.drain()
        self.assertEqual(self.count(),0)
        with self.assertRaises(Hold):self.d.event(2,'a','timer','a','tick')
        self.d.close()
        d=Runtime(self.path,'change',NoModels())
        self.addCleanup(d.close)
        self.assertTrue(d.read('paused'))
        d.switch.unlink()
        d.drain()
        d.drain()
        self.assertEqual(d.external.execute('SELECT COUNT(*) FROM receipts').fetchone()[0],1)

    def test_window(self):
        self.owner['contact_window']=[2,28]
        self.enqueue()
        self.d.drain()
        self.assertEqual(self.count(),0)

    def test_owner_limit(self):
        self.owner['contact_limit']=1
        self.enqueue()
        self.d.drain()
        with self.d.db:
            self.d.write('a',dict(person='secret-a',allowed=True,opened=1))
            self.d.stage('a','question',scope_id='authority',text=self.d.read('approved_questions')['authority'])
        self.d.drain()
        self.assertEqual(self.count(),1)

    def test_unregistered_action(self):
        self.enqueue()
        del self.owner['effects']['discovery']
        self.d.drain()
        self.assertEqual(self.count(),0)

    def test_policy_veto(self):
        self.d.rules['R04']['tier']='never'
        self.enqueue()
        self.d.drain()
        self.assertEqual(self.count(),0)

    def test_compaction(self):
        self.enqueue()
        self.d.drain()
        with self.d.db:self.d.write('a',dict(person='secret-a',allowed=True,due=25))
        snap=self.d.snapshot(['a'])
        self.assertEqual(snap['facts'][-2]['superseded_by'],snap['facts'][-1]['id'])
        compact(self.d)
        self.assertEqual(self.d.read('a')['due'],25)
        self.assertEqual(len(self.d.snapshot(['a'])['facts']),2)

    def test_forget_and_deny(self):
        self.enqueue()
        self.enqueue('b')
        self.d.drain()
        with self.d.db:self.d.write('snapshot/1',self.d.snapshot(['a','b']))
        forget(self.d,'a')
        forget(self.d,'a')
        for db in (self.d.db,self.d.external):
            self.assertNotIn('secret-a',' '.join(db.iterdump()))
        self.assertEqual(self.d.read('b')['person'],'secret-b')
        self.assertFalse(self.d.read('a')['allowed'])
        self.d.disclose('again','a','secret-a','Please quote.',{})
        self.assertNotIn('secret-a',' '.join(self.d.db.iterdump()))
        self.assertFalse(self.d.read('a')['allowed'])

    def test_forget_race(self):
        self.enqueue()
        with self.d.db:self.d.db.execute("UPDATE outbox SET status='sending'")
        with self.assertRaises(RuntimeError):forget(self.d,'a')

    def test_conflicting_review(self):
        review(self.path,'submit',dict(id='x',scope='Actor: Ben'))
        with self.assertRaises(ValueError):review(self.path,'submit',dict(id='x',scope='Different'))

    def test_fresh_process_checkpoint(self):
        evidence=ROOT/'traces/change-2'
        path=self.path/'resumed'
        for day in [3,6,8,17,22,28]:
            c=Cycle(path,'change',Meter(evidence/'calls.json',False))
            try:report=c.run(stop=day)
            finally:c.d.close()
        self.assertTrue(all(checks(report).values()))
        self.assertEqual(report['receipts'],json.loads((evidence/'run.json').read_text())['receipts'])

if __name__=='__main__':unittest.main()
