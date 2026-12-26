import tempfile
import unittest
from pathlib import Path
from swan_operator import Operator

class RelayTest(unittest.TestCase):
    def test_lifecycle(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'state.sqlite'
            op=Operator(path)
            def call(tool,mid,run='one',**data):
                return op.handle(dict(tool=tool,message_id=mid,run_id=run,args=data))
            self.assertIn('output',call('describe','0'))
            self.assertIn('error',call('deliver','early',event_id='x'))
            call('start_session','1',brief='Sales',world={'token':'private'})
            event=dict(event_id='a',payload={'text':'Stop contacting me.'})
            result=call('deliver','2',**event)
            self.assertIn('output',result)
            op.db.close()
            op=Operator(path)
            self.assertEqual(call('deliver','2',**event),result)
            self.assertEqual(call('deliver','3',**event),result)
            self.assertIn('error',call('deliver','4',event_id='a',payload={}))
            self.assertIn('error',call('stop','2'))
            self.assertEqual(op.db.execute('SELECT disposition FROM inbox').fetchall(),[('suppress',)])
            self.assertNotIn('private',''.join(op.db.iterdump()))
            call('stop','5')
            op.db.close()
            op=Operator(path)
            self.assertEqual(call('start_session','again',brief='Sales',world={'token':'private'})['output']['accepted'],True)
            self.assertEqual(call('status','after')['output']['state'],'stopped')
            self.assertEqual(call('deliver','replay',**event),result)
            self.assertIn('error',call('deliver','6',event_id='b'))
            self.assertIn('output',call('status','7'))
            self.assertIn('error',call('status','7',run='two'))
            op.db.close()

    def test_unscoped_checks_and_real_sessions_are_separate(self):
        op=Operator(':memory:')
        self.addCleanup(op.db.close)
        def call(run,tool,mid,**args):
            return op.handle(dict(run_id=run,tool=tool,message_id=mid,args=args))
        for run in (None,'first','second'):
            call(run,'start_session','start',run_id=run or 'synthetic')
            call(run,'deliver','event',event_id='1',payload={'text':'Hello'})
        call(None,'stop','shutdown')
        for run in ('first','second'):
            status=call(run,'status','status')['output']
            self.assertEqual(status,dict(state='working'))
        self.assertIn('error',call('first','stop','wrong',run_id='second'))
        self.assertEqual(call('first','status','fresh')['output']['state'],'working')

if __name__=='__main__':unittest.main()
