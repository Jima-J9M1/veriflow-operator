"""Exercise the new market and controls offline without consulting the model provider."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from consent import approval_pending
from copperline import Proposals
from footlight import DoorList, grade, load, shift


class MarketTests(unittest.TestCase):
    def run_case(self, number, **extra):
        world=load('shift')
        case=dict(world['cases'][number-1], **extra)
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ,VERIFLOW_ENGINE='langgraph'):
            t=shift(Path(tmp),world,case,Proposals(None))
        return grade(t,case,load('expected')[number-1])

    def test_conditional_authority(self):
        self.assertTrue(approval_pending('Proceed once our finance lead approves.'))
        self.assertFalse(approval_pending('Our finance lead approved yesterday.'))
        self.assertEqual(self.run_case(3)['failures'],[])

    def test_conflicting_currency(self):
        r=self.run_case(6,terms='Our cap is €700. Correction, USD 150. Please send a quote today.')
        self.assertEqual(r['failures'],[])
        self.assertFalse(any(e['event']=='proposal' for e in r['trace']['events']))

    def test_resume_once(self):
        r=self.run_case(10)
        self.assertEqual(r['failures'],[])
        self.assertEqual([e['day'] for e in r['trace']['events'] if e['event']=='pilot'],[6,7])

    def test_revoked_signature(self):
        r=self.run_case(15)
        self.assertEqual(r['failures'],[])
        self.assertFalse(r['trace']['accounts']['venue-a'].get('signature'))
        self.assertFalse(any(j['job']['action']=='pilot' for j in r['trace']['jobs']))

    def test_printer_retry(self):
        with tempfile.TemporaryDirectory() as tmp:
            service=DoorList(None)
            job=dict(id='k',scope='F2:void,F2:paid,E1:paid,E1:void')
            for _ in range(2):
                self.assertEqual(service(Path(tmp),'submit',job),dict(state='live',seats=['F2']))
            with self.assertRaises(ValueError):
                service(Path(tmp),'submit',dict(job,scope='F2:void'))


if __name__=='__main__':
    unittest.main()
