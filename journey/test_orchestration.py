"""Optional paired replay invariants. No external services or model credentials."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import tempfile
import unittest
from pathlib import Path
from compare_orchestration import ENGINES, runner
from intelligence import Hold


class Controls(unittest.TestCase):
    def test_contended_day(self):
        for engine in ENGINES:
            with self.subTest(engine=engine), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                with runner(engine, root, 'change') as r:
                    r.step(1)
                gate = Barrier(3, timeout=10)
                def advance(_):
                    with runner(engine, root, 'change') as worker:
                        gate.wait()
                        try:
                            worker.step(2)
                        except ValueError as exc:
                            if str(exc) != 'Unexpected day':
                                raise
                            return 'stale'
                        return 'committed'
                with ThreadPoolExecutor(3) as pool:
                    self.assertCountEqual(pool.map(advance, range(3)), ['committed','stale','stale'])
                with runner(engine, root, 'change') as r:
                    self.assertEqual(r.cycle.d.read('complete'), 2)
                    r.step(3)
                    self.assertEqual(r.cycle.d.read('complete'), 3)

    def test_review_and_owner_pause_survive_reopen(self):
        for engine in ENGINES:
            with self.subTest(engine=engine), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                with runner(engine,root,'change') as r:
                    for day in range(1,9):
                        r.step(day)
                    ticket = r.step(9,review='t11')
                    self.assertTrue(ticket)
                with runner(engine,root,'change') as r:
                    d = r.cycle.d
                    with self.assertRaises(Hold):
                        r.step(9)
                    with self.assertRaises(Hold):
                        r.step(9,review='t11',resume='wrong')
                    d.switch.touch()
                    with self.assertRaises(Hold):
                        r.step(9,review='t11',resume=ticket)
                    d.switch.unlink()
                    self.assertEqual(d.read('complete'),8)
                    r.step(9,review='t11',resume=ticket)
                    with self.assertRaises(ValueError):
                        r.step(9,review='t11',resume=ticket)
                    self.assertEqual(d.read('t11')['quoted'],dict(revision=2,cents=52000))

    def test_terms_change_while_waiting(self):
        for engine in ENGINES:
            with self.subTest(engine=engine), tempfile.TemporaryDirectory() as tmp:
                with runner(engine,Path(tmp),'change') as r:
                    for day in range(1,9):
                        r.step(day)
                    token=r.step(9,review='t11')
                    d=r.cycle.d
                    d.event(8,'test/reprice','owner','campaign','terms',revision=3,cents=54000)
                    with self.assertRaises(Hold):
                        r.step(9,review='t11',resume=token)
                    self.assertEqual(d.read('complete'),8)
                    self.assertIsNone(d.read('t11').get('quoted'))


if __name__=='__main__':
    unittest.main()
