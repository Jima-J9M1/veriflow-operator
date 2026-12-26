"""Restart, isolation and unfamiliar-language checks with no network provider."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from inbox_rehearsal import Rehearsal


class Continuity(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.r = Rehearsal(Path(tmp.name))
        self.addCleanup(self.r.close)
        self.r.put('terms','owner','terms',1,revision=1,cents=18000)

    def other_session(self):
        for tool,args in [('start_session',{}), ('deliver',dict(event_id='tick',kind='tick',
                                                              virtual_now=20,payload={}))]:
            result=self.r.op.handle(dict(tool=tool,run_id='unrelated',message_id=tool,args=args))
            self.assertNotIn('error',result)

    def test_unknown_prompt_survives_restart(self):
        r=self.r
        r.put('new','buyer','disclosure',2,text='We host a silent reading club. Would the list cope with transfers instead of cancellations?')
        self.other_session()
        results=r.worker.drain()
        self.assertEqual([v['disposition'] for v in results],['processed','review','processed'])
        r.close()
        r.open()
        self.assertTrue(r.d.read(r.account)['review'])
        self.assertIsNone(r.worker.once())
        self.assertEqual(r.receipts(),[])

    def test_retry_order_restart_and_isolation(self):
        r=self.r
        r.put('later','owner','terms',2,revision=2,cents=15500)
        self.other_session()
        with patch('swan_worker.time.time',return_value=100), patch.object(r.worker,'_attempt',side_effect=TimeoutError):
            self.assertEqual(r.worker.once(supervised=True)['delay'],2)
        r.close()
        r.open()
        with patch('swan_worker.time.time',return_value=101):
            self.assertEqual(r.worker.once()['event'],'tick')
            self.assertIsNone(r.worker.once())
        with patch('swan_worker.time.time',return_value=102):
            self.assertEqual([x['event'] for x in r.worker.drain(supervised=True)],['terms','later'])
        self.assertEqual(r.d.read('terms')['revision'],2)
        self.assertEqual(r.op.db.execute('SELECT count(*) FROM worker_retries').fetchone(),(0,))

    def test_repeated_timeout_holds_only_failed_session(self):
        r=self.r
        for now,status in [(10,'retry'),(12,'retry'),(16,'review')]:
            with patch('swan_worker.time.time',return_value=now), patch.object(r.worker,'_attempt',side_effect=ConnectionError('private input')):
                self.assertEqual(r.worker.once(supervised=True)['disposition'],status)
        self.assertEqual(r.op.db.execute('SELECT reason FROM outbound_holds').fetchone(),('Worker failure: ConnectionError',))
        self.other_session()
        self.assertEqual(r.worker.once()['event'],'tick')
        self.assertIsNone(r.worker.once())

    def test_withdrawal_preempts_retry(self):
        r=self.r
        with patch.object(r.worker,'_attempt',side_effect=TimeoutError):
            r.worker.once(supervised=True)
        r.put('stop','buyer','disclosure',2,text='Please stop contacting us.')
        self.assertEqual(r.worker.once()['disposition'],'suppress')
        self.assertFalse(r.d.read(r.account)['allowed'])
        self.assertEqual(r.receipts(),[])

    def test_unexpected_error_is_scoped_and_sanitized(self):
        r=self.r
        self.other_session()
        with patch.object(r.worker,'_attempt',side_effect=ValueError('private text')):
            result=r.worker.once(supervised=True)
        self.assertEqual(result['reason'],'Worker failure: ValueError')
        self.assertEqual(r.worker.once()['event'],'tick')
        self.assertIsNone(r.worker.once())
