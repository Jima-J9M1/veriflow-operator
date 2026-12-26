"""Follow-up decisions must refer to the customer's own example."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from copperline import Proposals
from footlight import load, shift
from intelligence import validate, Hold


class ExampleReview(unittest.TestCase):
    context=dict(acceptance=dict(example='For input X1 twice, report X1 once.'))
    fit=dict(choice='fit',input='input X1 twice',output='report X1 once',missing='')

    def test_two_excerpts(self):
        self.assertEqual(validate('research',self.context,self.fit),self.fit)
        for changes in [dict(output='report X2 once'),dict(input=''),dict(input='report X1 once'),
                        dict(input='twice, report',output='report X1 once'),dict(output=None),
                        dict(missing='unknown output'),dict(input='X1')]:
            with self.subTest(changes=changes),self.assertRaises(Hold):
                validate('research',self.context,dict(self.fit,**changes))

    def test_exact_suffix_only(self):
        ctx=dict(acceptance=dict(self.context['acceptance'],format='clauses'))
        answer=dict(self.fit,input=ctx['acceptance']['example'],output='report X1 once.')
        self.assertEqual(validate('research',ctx,answer)['input'],'For input X1 twice')
        self.assertEqual(validate('research',ctx,dict(answer,output='report X1 once'))['input'],'For input X1 twice')
        for output in ('X1 once.', 'report X9 once.', 'input X1 twice', 'once.'):
            with self.assertRaises(Hold):
                validate('research',ctx,dict(answer,output=output))

    def test_require_missing_fact(self):
        for choice in ('clarify','decline'):
            answer=dict(choice=choice,input='',output='',missing='No example input.')
            self.assertEqual(validate('research',self.context,answer),answer)
            with self.assertRaises(Hold):
                validate('research',self.context,dict(answer,missing=''))

    def run_example(self,number,decision):
        requests=[]
        class Research(Proposals):
            def predict(self,role,ctx):
                if role!='research':return super().predict(role,ctx)
                self.calls.append(role)
                if not ctx.get('acceptance'):return {'choice':'clarify'},'first',False
                requests.append(ctx)
                return decision,'review',False

        world=load('shift')
        with tempfile.TemporaryDirectory() as temp,patch.dict(os.environ,VERIFLOW_ENGINE='langgraph'):
            result=shift(Path(temp),world,world['cases'][number-1],Research(None))
        self.assertEqual(len(requests),1)
        self.assertEqual(set(requests[0]),{'need','acceptance','offer','limits'})
        return result

    def test_identity_independent_evidence(self):
        decision=dict(choice='fit',input='D4 paid twice and C2 paid then void',
                      output='print D4 once and omit C2',missing='')
        for number in (1,2):
            r=self.run_example(number,decision)
            self.assertEqual(r['accounts']['venue-a']['example_review'],decision)
            self.assertEqual(r['proof'],[dict(state='live',seats=['B9','G7'])])
            self.assertTrue(any(e['event']=='approval-request' for e in r['events']))

    def test_hold_without_further_buyer_messages(self):
        for decision in (self.fit,dict(choice='clarify',input='',output='',missing='Missing sort order'),
                         dict(choice='decline',input='',output='',missing='Outside service limits')):
            r=self.run_example(1,decision)
            self.assertTrue(r['accounts']['venue-a']['review'])
            self.assertFalse(r['proof'])
            self.assertFalse(any(e['event']=='approval-request' for e in r['events']))
            self.assertEqual(sum(r.get('scope_id')=='acceptance' for r in r['receipts']),1)


if __name__=='__main__':
    unittest.main()
