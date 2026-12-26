import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from inbox_rehearsal import Rehearsal
from mock_market import MockMarket, messages
from swan_worker import Worker


class ReceiptCommit(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.r = Rehearsal(Path(tmp.name), start=False, session=('local-run','local-run'))
        self.addCleanup(self.r.close)
        self.r.send('start_session','start',virtual_now=0)
        self.events = messages(self.r)
        self.bind()
        for event in self.events[:3]:
            self.deliver(event)
        self.worker.drain(2)

    def deliver(self, event):
        # Preserve the signed fixture body. The session defaults to the envelope run.
        response = self.r.op.handle(dict(tool='deliver', run_id=self.r.session[0],
                                         message_id=event['event_id'], args=event))
        self.assertEqual(response['output']['status'], 'deferred')

    def bind(self):
        r = self.r
        original = r.worker.bindings[r.session]
        self.worker = Worker(r.op,{r.session:MockMarket(r.d,r.account,original.authorize)})

    def test_restart_after_ledger_before_processing_commit(self):
        r = self.r
        stage = self.worker.stage_receipts
        def crash():
            stage()
            self.assertEqual(r.op.db.execute('SELECT count(*) FROM outbound').fetchone(),(1,))
            raise RuntimeError('crash')
        with patch.object(self.worker,'stage_receipts',crash):
            with self.assertRaisesRegex(RuntimeError,'crash'):
                self.worker.once()
        self.assertEqual(len(r.receipts()),1)
        self.assertEqual(r.op.db.execute('SELECT count(*) FROM outbound').fetchone(),(0,))
        self.assertEqual(r.op.db.execute('SELECT count(*) FROM processing').fetchone(),(2,))
        r.close()
        r.open()
        self.bind()
        self.assertEqual(self.worker.once()['event'],'scope')
        self.assertIsNone(self.worker.once())
        rows = r.op.db.execute('SELECT body FROM outbound').fetchall()
        self.assertEqual([json.loads(x[0]) for x in rows],r.receipts())
        self.assertEqual(len(rows),1)
        self.assertEqual(r.send('status','after')['state'],'working')

    def test_conflicting_receipt_holds_only_its_session(self):
        r = self.r
        self.worker.once()
        with r.op.db:
            r.op.db.execute("UPDATE outbound SET body='{}'")
        self.deliver(self.events[3])
        self.assertEqual(self.worker.once()['disposition'],'review')
        self.assertEqual(r.op.db.execute('SELECT reason FROM outbound_holds').fetchone(),('Receipt conflict',))
        self.deliver(self.events[4])
        r.op.handle(dict(tool='start_session',run_id='other',message_id='begin',args=dict(virtual_now=0)))
        r.op.handle(dict(tool='deliver',run_id='other',message_id='tick',args=self.events[0]))
        self.assertEqual(self.worker.once()['event'],'clock')
        self.assertIsNone(self.worker.once())
        self.assertEqual(r.op.db.execute('SELECT body FROM outbound').fetchone(),('{}',))
