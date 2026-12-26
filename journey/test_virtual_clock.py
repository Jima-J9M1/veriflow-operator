import unittest
from swan_operator import Operator
from swan_worker import Worker


class ContractClock(unittest.TestCase):
    def setUp(self):
        self.op=Operator(':memory:')
        self.addCleanup(self.op.db.close)
        self.worker=Worker(self.op)
        self.mid=0

    def send(self,tool,run='a',**args):
        self.mid+=1
        return self.op.handle(dict(run_id=run,tool=tool,args=args,message_id=str(self.mid)))['output']

    def tick(self,now,run='a',kind='tick'):
        self.send('deliver',run,event_id=str(self.mid),kind=kind,virtual_now=now,payload={})
        return self.worker.once()

    def test_clock_and_deadline(self):
        self.send('start_session',virtual_now=0,deadline_at=100)
        self.assertEqual(self.tick(10)['disposition'],'processed')
        self.assertEqual(self.tick(10)['disposition'],'processed')
        self.assertEqual(self.tick(9)['reason'],'Out-of-order virtual time')
        self.assertEqual(self.tick(101)['reason'],'Past virtual deadline')
        self.assertEqual(self.tick(True)['reason'],'Invalid virtual clock')
        self.assertEqual(self.tick(12,kind='malformed')['disposition'],'review')
        self.assertEqual(self.op.db.execute('SELECT stamp FROM clocks').fetchone(),(10,))

    def test_timezone_and_isolation(self):
        self.send('start_session',virtual_now='2026-12-24T09:00:00+03:00')
        self.send('start_session','b',virtual_now=0)
        self.assertEqual(self.tick('2026-12-24T06:01:00Z')['disposition'],'processed')
        self.assertEqual(self.tick('2026-12-24T05:59:00Z')['disposition'],'review')
        self.assertEqual(self.tick(1,'b')['disposition'],'processed')
        self.assertFalse(self.send('start_session','bad',virtual_now=3,deadline_at=1)['accepted'])

    def test_unbound_world_payloads(self):
        self.send('start_session',virtual_now=0)
        for kind in ('approval.decided','owner.changed','call.updated','delivery.updated','mail.received'):
            self.assertEqual(self.tick(10,kind=kind)['disposition'],'review')
        self.assertEqual(self.send('status'),dict(state='idle'))

    def test_retry_and_stop(self):
        args=dict(run_id='a',virtual_now=0,world=dict(operator_token='sensitive',mcp_url='private'))
        first=self.send('start_session',**args)
        self.assertEqual(self.send('start_session',**args),first)
        reply=self.send('deliver',kind='tick',virtual_now=1,event_id='x',payload={})
        self.assertEqual(self.send('status')['state'],'working')
        for _ in range(2):
            self.assertTrue(self.send('stop',stop_id='stop',reason='owner',virtual_now=2)['stopped'])
        self.assertEqual(self.send('deliver',kind='tick',virtual_now=1,event_id='x',payload={}),reply)
        self.assertIsNone(self.worker.once())
        self.assertEqual(self.send('status')['state'],'stopped')
        self.assertNotIn('sensitive',''.join(self.op.db.iterdump()))


if __name__=='__main__':
    unittest.main()
