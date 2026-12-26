from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from swan_operator import Operator
from swan_worker import Worker


class ConcurrentDelivery(unittest.TestCase):
    def test_shared_event_ids_and_retries_across_runs(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / 'events.sqlite'
            owner = Operator(path)
            self.addCleanup(owner.db.close)
            for run in ('one', 'two'):
                owner.handle(dict(run_id=run, tool='start_session', message_id='start',
                                  args=dict(virtual_now=0)))
            Worker(owner)

            def deliver(item):
                run, i, retry = item
                op = Operator(path)
                try:
                    return op.handle(dict(run_id=run, tool='deliver', message_id=f'm{i}-{retry}',
                                          args=dict(event_id=f'e{i}', kind='tick',
                                                    virtual_now=10, payload={})))
                finally:
                    op.db.close()

            def drain(_):
                op = Operator(path)
                try:
                    return Worker(op).drain()
                finally:
                    op.db.close()

            with ThreadPoolExecutor(max_workers=6) as pool:
                replies = list(pool.map(deliver, [(r,i,k) for i in range(12)
                                    for r in ('one','two') for k in range(3)]))
                self.assertTrue(all('output' in reply for reply in replies))
                results = [row for batch in pool.map(drain, range(4)) for row in batch]
            self.assertEqual(len(results), 24)
            self.assertTrue(all(row['disposition']=='processed' for row in results))
            self.assertEqual(owner.db.execute(
                'SELECT run,session,count(*) FROM processing GROUP BY run,session ORDER BY run'
            ).fetchall(), [('one','one',12), ('two','two',12)])
            self.assertEqual(Worker(owner).drain(), [])
