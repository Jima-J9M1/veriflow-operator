"""Integration of the local owner workspace with durable LangGraph state."""
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from sales import Cycle
from workspace import campaign, Invalid


class OwnerSessions(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.enterContext(patch.dict(os.environ, VERIFLOW_ENGINE='langgraph'))
        self.config = dict(company='Test',owner='Meri',product='change',price=480,
                           target=1,limit=8,mode='manual',audience='single')

    def request(self, session=None, decisions=None, **changes):
        frames = []
        result = campaign(dict(config=dict(self.config, **changes),session=session,
                               decisions=decisions or {}),frames.append,session_root=self.root)
        self.assertEqual([op for f in frames for op in f['operations']],result['operations'])
        self.assertEqual(result['engine'],'langgraph')
        return result

    def test_reopen_and_retries(self):
        first = self.request()
        sid = first['session']
        self.assertEqual((first['day'],first['checkpoint']),(5,4))
        self.assertTrue((self.root/sid/'graph.sqlite').is_file())
        quote = first['waiting'][0]['id']
        decisions = {quote:True}
        # No earlier days or day-five owner timeline should run again.
        original = Cycle.apply_owner_timeline
        def guard(cycle,day):
            self.assertGreater(day,5)
            return original(cycle,day)
        with patch.object(Cycle,'apply_owner_timeline',guard):
            second = self.request(sid,decisions)
        self.assertEqual((second['day'],second['checkpoint']),(7,6))
        self.assertEqual(second,self.request(sid,decisions))
        self.assertEqual(second['waiting'][0]['kind'],'pilot')
        self.assertEqual(second['pilots'],0)
        decisions[second['waiting'][0]['id']] = True
        final = self.request(sid,decisions)
        self.assertEqual((final['checkpoint'],final['booked'],final['pilots']),(28,1,1))
        self.assertEqual(len(final['daily']),28)
        self.assertEqual(len(final['audit']),2)
        self.assertEqual(final,self.request(sid,decisions))
        self.assertEqual(sum(r['action']=='update' for r in final['receipts']),1)
        with self.assertRaises(Invalid):self.request(sid,{quote:False})

    def test_block_wrong_campaign_changed_terms_and_decline(self):
        a,b = self.request(),self.request()
        q = a['waiting'][0]['id']
        with self.assertRaises(Invalid):self.request(b['session'],{q:True})
        with self.assertRaises(Invalid):self.request(a['session'],{q:True},price=500)
        with self.assertRaises(Invalid):self.request('../other',{q:True})
        closed = self.request(a['session'],{q:False})
        self.assertEqual((closed['booked'],closed['pilots']),(0,0))
        db = sqlite3.connect(self.root/b['session']/'desk.sqlite')
        self.addCleanup(db.close)
        with db:
            db.execute("UPDATE state SET body=? WHERE id='terms'",(json.dumps(dict(revision=2,cents=50000)),))
        with self.assertRaises(Invalid):
            self.request(b['session'],{b['waiting'][0]['id']:True})

    def test_disconnect_and_retry(self):
        first=self.request()
        sid=first['session']
        decisions={first['waiting'][0]['id']:True}
        def lost(frame):
            raise BrokenPipeError()
        expected=campaign(dict(config=self.config,session=sid,decisions=decisions),
                          lost,session_root=self.root)
        recovered=self.request(sid,decisions)
        self.assertEqual(expected,recovered)
        self.assertEqual(recovered['waiting'][0]['kind'],'pilot')
        self.assertEqual(sum(r['action']=='quote' for r in recovered['receipts']),1)

    def test_buyer_withdraws_while_waiting(self):
        first=self.request()
        sid=first['session']
        item=first['waiting'][0]
        db=sqlite3.connect(self.root/sid/'desk.sqlite')
        self.addCleanup(db.close)
        with db:
            db.execute("UPDATE state SET body=json_set(body,'$.allowed',0) WHERE id=?",(item['account'],))
        with self.assertRaises(Invalid):self.request(sid,{item['id']:True})

    def test_multiple_buyers(self):
        self.config.update(audience='all',target=6)
        decisions = {}
        result = self.request()
        for _ in range(50):
            if result['complete']:break
            decisions[result['waiting'][0]['id']] = True
            result = self.request(result['session'],decisions)
        self.assertTrue(result['complete'])
        self.assertGreaterEqual(result['booked'],6)
        self.assertEqual(result['pilots'],1)
        self.assertEqual(len(result['daily']),28)


if __name__=='__main__':unittest.main()
