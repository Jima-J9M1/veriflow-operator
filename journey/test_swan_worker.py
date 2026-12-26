"""Offline inbox acceptance tests with a local trusted source and simulated printer."""
import subprocess
import sys
import time
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from inbox_rehearsal import Rehearsal
from swan_worker import Worker


class Inbox(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.r=Rehearsal(self.root)
        self.addCleanup(lambda:self.r.close())

    def test_full_rehearsal(self):
        result=self.r.run()
        self.assertEqual([x['action'] for x in result['receipts']],['question','quote','calendar','update'])
        self.assertEqual(result['receipts'][1]['terms'],dict(revision=2,cents=15500))
        self.assertEqual(result['service'],dict(state='live',seats=['B9','G7']))
        self.assertEqual(result['assessment']['choice'],'fit')
        self.assertIn('omit C2',result['assessment']['output'])
        self.assertEqual([x[0] for x in result['operations']],['submit','status'])
        self.assertEqual(self.r.send('status','status'),{'state':'idle'})
        self.assertEqual([r['disposition'] for r in result['results']].count('processed'),8)

    def test_forged_owner_and_stale_approval(self):
        self.r.qualify()
        for eid,source,rev in [('fake','buyer',1),('wrong','owner',2)]:
            r=self.r.step(eid,source,'quote',4,revision=rev,cents=18000)
            self.assertEqual(r['disposition'],'review')
        self.assertEqual([r['action'] for r in self.r.receipts()],['question'])

    def test_withdrawal_preempts_waiting_order(self):
        scope=self.r.book()
        self.r.put('sign','signature','signature',6,scope=scope)
        self.r.put('finish','owner','production',7,scope=scope,approved=True)
        self.r.put('withdraw','buyer','disclosure',6,text='Stop contacting me immediately.')
        results=self.r.worker.drain()
        self.assertEqual(results[0]['event'],'withdraw')
        self.assertEqual([r['disposition'] for r in results],['suppress']*3)
        self.assertFalse(self.r.service.operations)

    def test_paused_and_owner_veto(self):
        scope=self.r.book()
        self.r.step('pause','owner','pause',6,value=True)
        self.assertEqual(self.r.step('wait','signature','signature',6,scope=scope)['disposition'],'review')
        self.r.step('resume','owner','pause',7,value=False)
        self.r.step('sign','signature','signature',7,scope=scope)
        veto=self.r.step('finish','owner','production',8,scope=scope,approved=False)
        self.assertEqual(veto['reason'],'Owner refused production')
        self.assertFalse(self.r.service.operations)

    def test_restart_after_service_commit(self):
        scope=self.r.book()
        self.r.step('sign','signature','signature',6,scope=scope)
        self.r.put('finish','owner','production',7,scope=scope,approved=True)
        def crash(path,op,job):
            result=self.r.service(path,op,job)
            if op=='submit':raise RuntimeError('worker died')
            return result
        with patch.object(self.r.d,'factory',crash),self.assertRaisesRegex(RuntimeError,'worker died'):
            self.r.worker.once()
        self.r.close()
        self.r=Rehearsal(self.root)
        self.assertEqual(self.r.worker.once()['reason'],'Service status live')
        self.assertEqual([x[0] for x in self.r.service.operations],['status'])
        self.assertEqual(sum(r['action']=='update' for r in self.r.receipts()),1)

    def test_timeout_before_save(self):
        self.r.service.fault='before'
        result=self.r.run()
        self.assertEqual([x[0] for x in result['operations']],['submit','status','submit','status'])
        self.assertEqual(len(set(x[1] for x in result['operations'])),1)
        self.assertEqual(result['service']['state'],'live')

    def test_stop_survives_restart(self):
        self.r.put('p','owner','terms',1,revision=1,cents=18000)
        self.r.send('stop','end')
        self.r.close()
        self.r.open()
        self.assertIsNone(self.r.worker.once())
        self.assertIsNone(self.r.d.read('terms'))

    def test_background_worker(self):
        script=Path(__file__).with_name('swan_worker.py')
        proc=subprocess.Popen([sys.executable,str(script),'--watch','--db',str(self.root/'inbox.sqlite')])
        try:
            self.r.send('deliver','unmapped',event_id='external',payload={'text':'Please send a quote.'})
            for _ in range(100):
                if self.r.op.db.execute("SELECT disposition FROM inbox").fetchone()==('review',):
                    break
                self.assertIsNone(proc.poll())
                time.sleep(.05)
            self.assertEqual(self.r.send('status','poll'),{'state':'idle'})
            self.assertEqual(self.r.op.db.execute('SELECT disposition FROM inbox').fetchone(),('review',))
            self.assertFalse(self.r.receipts())
        finally:
            proc.terminate()
            proc.wait(timeout=5)

    def test_missing_adapter_is_explicit(self):
        self.r.put('p','owner','terms',1,revision=1,cents=18000)
        self.assertEqual(Worker(self.r.op).once()['disposition'],'review')
        self.assertIsNone(self.r.d.read('terms'))

    def test_other_session_cannot_borrow_binding(self):
        def send(tool,mid,**data):
            return self.r.op.handle(dict(run_id='local-run',tool=tool,message_id=mid,
                                    args=dict(session_id='other',**data)))
        send('start_session','start2')
        send('deliver','other-event',event_id='p',event={'kind':'terms','payload':{'day':1}})
        self.r.put('p','owner','terms',1,revision=1,cents=18000)
        self.assertEqual([r['disposition'] for r in self.r.worker.drain()],['review','processed'])
        self.assertEqual(self.r.d.read('terms')['cents'],18000)


if __name__=='__main__':
    unittest.main()
