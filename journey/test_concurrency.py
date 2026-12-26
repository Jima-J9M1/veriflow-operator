"""Offline contention tests. Every worker owns a separate Runtime and SQLite connections."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
from pathlib import Path
import tempfile
from threading import Barrier
import unittest

from runtime import Runtime

OLD = dict(revision=1, cents=48000)
NEW = dict(revision=2, cents=52000)


class Offline:
    def predict(self, role, ctx):
        if role != 'conversation' or ctx['text'] != 'Quote please':
            raise AssertionError((role, ctx))
        return dict(choice='quote', evidence='Quote', day=None), 'offline', False


class Contention(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.d = self.open()
        self.addCleanup(self.d.close)
        self.d.event(1, 'initial', 'owner', 'campaign', 'terms', **OLD)
        with self.d.db:
            for k in 'abcd':
                self.d.write(k, dict(person=k, allowed=True, wants_quote=True,
                                     requested=k == 'd', budget=60000))
        self.d.event(1, 'approved', 'owner', 'd', 'quote', **OLD)

    def open(self):
        return Runtime(self.root, 'change', Offline())

    def race(self, jobs):
        gate = Barrier(len(jobs), timeout=10)
        def work(job):
            with closing(self.open()) as desk:
                gate.wait()
                job(desk)
        with ThreadPoolExecutor(len(jobs)) as pool:
            list(pool.map(work, jobs))

    def receipts(self):
        return [json.loads(body) for body, in self.d.external.execute('SELECT body FROM receipts')]

    def test_stop_during_receipt(self):
        # Inject a second writer exactly between send authorization and acknowledgement.
        calls = []
        with closing(self.open()) as other:
            def interrupt(sql):
                if sql.startswith('INSERT INTO receipts'):
                    other.disclose('cancel', 'd', 'd', 'Stop contacting us.', {})
                    calls.append('committed')
            self.d.external.set_trace_callback(interrupt)
            self.d.drain()
        self.assertEqual(calls, ['committed'])
        self.assertFalse(self.d.read('d')['allowed'])
        self.assertEqual(self.d.read('d')['quoted'], OLD)
        self.assertEqual(len(self.receipts()), 1)

    def test_competing_dispatchers(self):
        self.race([lambda d: d.drain()] * 8)
        self.assertEqual(len(self.receipts()), 1)
        events = [json.loads(t)['event'] for t, in self.d.db.execute('SELECT body FROM trace')]
        self.assertEqual(events.count('dispatch'), 1)
        self.assertEqual(events.count('confirmed') + events.count('reconciled'), 1)

    def test_burst_then_dispatch(self):
        def payment(d):
            with self.assertRaisesRegex(ValueError, 'Event not permitted'):
                d.event(1, 'payment', 'payments', 'a', 'settled', cents=48000)
        def reply(k):
            return lambda d: d.event(1, 'reply/'+k, 'mail', k, 'inbound', text='Quote please')
        self.race([reply(k) for k in 'abcabc'] + [
            lambda d: d.event(1, 'reprice', 'owner', 'campaign', 'terms', **NEW),
            lambda d: d.disclose('cancel', 'd', 'd', 'Stop contacting us.', {}),
            payment])
        self.assertEqual(self.d.read('terms'), NEW)
        self.assertFalse(self.d.read('d')['allowed'])
        self.assertEqual(self.d.db.execute('SELECT count(*) FROM events').fetchone()[0], 6)
        for k in 'abc':
            self.assertTrue(self.d.read(k)['requested'])
            self.assertFalse(self.d.read(k).get('quote_ok'))
            self.d.event(1, 'approve/'+k, 'owner', k, 'quote', **NEW)
        self.race([lambda d: d.drain()] * 4)
        self.assertEqual(sorted((r['account'], r['terms']['cents']) for r in self.receipts()),
                         [(k, 52000) for k in 'abc'])

    def test_stale_worker_clock(self):
        with closing(self.open()) as other:
            other.event(3, 'next', 'owner', 'campaign', 'terms', **NEW)
        with self.assertRaisesRegex(ValueError, 'Clock moved backwards'):
            self.d.event(2, 'late', 'owner', 'campaign', 'pause', value=True)
        self.assertEqual(self.d.read('day'), 3)


if __name__ == '__main__':
    unittest.main()
