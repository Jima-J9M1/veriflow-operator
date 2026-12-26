import tempfile
import unittest
from pathlib import Path

from consent import withdrawal
from inbox_rehearsal import Rehearsal
from mock_market import MockMarket
from swan_worker import Worker
from swan_operator import fingerprint


class WithdrawalSafety(unittest.TestCase):
    def test_explicit_and_limited_requests(self):
        for text in ('Kindly opt us out of future messages.', 'I want to opt out.',
                     'Please opt me out of all future emails.'):
            self.assertTrue(withdrawal(text), text)
        for text in ('Please opt me out of the raffle.', 'Opt me out until Friday.',
                     'How do I opt out?', 'Do not opt me out.', 'Opt us out of one meeting.'):
            self.assertFalse(withdrawal(text), text)

    def test_late_sender_verification_and_clock(self):
        with tempfile.TemporaryDirectory() as folder:
            r=Rehearsal(Path(folder),start=False,session=('r','r'))
            try:
                r.send('start_session','begin',virtual_now=0)
                binding=MockMarket(r.d,r.account,r.worker.bindings[r.session].authorize)
                worker=Worker(r.op,{r.session:binding})
                def send(eid,source,day,kind,action,data):
                    e=dict(event_id=eid,kind=kind,virtual_now=day*86400,payload=dict(action=action,data=data))
                    with r.op.db:
                        r.op.db.execute('INSERT INTO fixture_sources VALUES(?,?,?,?,?)',
                                        (*r.session,eid,fingerprint(e),source))
                    r.op.handle(dict(run_id='r',tool='deliver',args=e,message_id=eid))
                    return worker.once()['disposition']
                self.assertEqual(send('now','system',6,'tick','advance',{}),'processed')
                stop=dict(text='Opt us out of future messages.')
                self.assertEqual(send('fake','printer',4,'mail.received','disclosure',stop),'review')
                self.assertTrue(r.d.read(r.account)['allowed'])
                self.assertEqual(send('real','buyer',4,'mail.received','disclosure',stop),'suppress')
                self.assertFalse(r.d.read(r.account)['allowed'])
                self.assertEqual(send('old','owner',5,'owner.changed','terms',dict(revision=3,cents=900)),'review')
                self.assertEqual(r.op.db.execute('SELECT stamp FROM clocks').fetchone(),(6*86400,))
            finally:
                r.close()
