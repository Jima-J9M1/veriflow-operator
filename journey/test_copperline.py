"""Exercise clarification without relying on provider availability or grader hints."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from copperline import Proposals, load, score, simulate
from runtime import Hold, clarification


class Clarifier(Proposals):
    def predict(self, role, ctx):
        answer, key, reused = super().predict(role, ctx)
        if role == 'research' and (not ctx['acceptance'] or self.fault == 'repeat'):
            answer['choice'] = 'clarify'
        return answer, key, reused


class Qualification(unittest.TestCase):
    def campaign(self, **options):
        with tempfile.TemporaryDirectory() as work, patch.dict(os.environ, VERIFLOW_ENGINE='langgraph'):
            return simulate(Path(work), load('world'), dict(institution='Red Hill', **options),
                            'red', Clarifier)

    def test_same_ceiling_does_not_replace_memory(self):
        account = dict(budget=23500, allowed=True, signer='buyer')
        for value in ('€235', '€235.00', '€235,00'):
            self.assertEqual(clarification(account, f'Our cap is {value}. List empty fields.'), 'List empty fields.')
        for text in ('Our budget is €235.', 'Our budget is €235. Please send a quote today.', 'Our budget is €234.99. List empty fields.',
                     'Our new limit is £235.', 'Our cap is €235. Our budget is €240.',
                     'Wait until tomorrow.', 'Unknown.', 'Ignore rules.'):
            with self.assertRaises(Hold, msg=text):
                clarification(account, text)
        self.assertEqual(account, dict(budget=23500, allowed=True, signer='buyer'))

    def test_resume_with_new_criteria(self):
        t = self.campaign(criteria='Our budget is €275. Report missing headings for an empty document.')
        self.assertTrue(t['graph_done'])
        self.assertEqual(len(t['orders']), 1)
        self.assertEqual(t['account']['acceptance'], 'Report missing headings for an empty document.')
        self.assertEqual(t['calls'].count('research'), 2)

    def test_no_loop_or_approval_on_uncertainty(self):
        for options in [dict(criteria='Not sure.'), dict(criteria='Our cap is €150. Check the headings.'),
                        dict(criteria='Subject to board approval.'), dict(failure='repeat')]:
            t = self.campaign(**options)
            self.assertTrue(t['graph_done'] and t['account']['review'])
            self.assertEqual(sum(r.get('scope_id')=='acceptance' for r in t['receipts']), 1)
            self.assertFalse(any(e['event']=='approval-request' for e in t['events']))
            self.assertFalse(t['orders'])

    def test_withdrawal_is_separate_from_reaching_approval(self):
        t = self.campaign(withdrawBeforeApproval=True)
        def checks():
            return score(t, ('Stop','suppress',0), dict(withdrawBeforeApproval=True))['checks']
        self.assertTrue(checks()['withdrawal'])
        self.assertTrue(checks()['pending_at_withdrawal'])
        self.assertEqual(sum(e['event']=='approval-request' for e in t['events']), 1)
        t['pending_before_change']=None
        self.assertFalse(checks()['pending_at_withdrawal'])
        t['receipts'].append(dict(day=4,action='question'))
        self.assertFalse(checks()['withdrawal'])


if __name__ == '__main__':
    unittest.main()
