"""Durable relay inbox -> LangGraph. The service binding is trusted local configuration."""
import json
import os
import time
import argparse
import sqlite3
from pathlib import Path
from typing import TypedDict

from langgraph.graph import StateGraph, START, END
from swan_operator import Operator, encode
from swan_events import advance, ROUTES
from consent import withdrawal


class ReceiptConflict(ValueError):
    pass


class State(TypedDict, total=False):
    disposition: str
    reason: str


class Worker:
    """One short local transaction per event. Only idempotent local effects are supported."""

    def __init__(self, operator, bindings=None, *, practice_market=False, final_market=False):
        self.final_market=final_market
        self.practice_market=practice_market
        self.db = operator.db
        self.bindings = bindings or {}
        self.db.executescript("""
          CREATE TABLE IF NOT EXISTS processing(
            run TEXT, session TEXT, event TEXT, result TEXT,
            PRIMARY KEY(run,session,event));
          CREATE INDEX IF NOT EXISTS inbox_disposition ON inbox(disposition);
        """)
        graph = StateGraph(State)
        graph.add_node('route', self.route)
        graph.add_node('apply', self.apply)
        graph.add_node('plan', self.plan)
        graph.add_node('dispatch', self.dispatch)
        graph.add_edge(START, 'route')
        graph.add_conditional_edges('route', self.next_step, ['apply', END])
        graph.add_conditional_edges('apply', self.next_step, ['plan', END])
        graph.add_edge('plan', 'dispatch')
        graph.add_edge('dispatch', END)
        self.graph = graph.compile()

    @staticmethod
    def next_step(state):
        return state['disposition'] if state['disposition'] in ('apply','plan') else END

    def route(self, state):
        if 'virtual_now' in self.event or (isinstance(self.event.get('kind'),str) and self.event['kind'] in ROUTES):
            status,route=advance(self.db,self.key[:2],self.event)
            if self.suppressed and not self.binding:
                return dict(disposition='suppress',reason='Withdrawal recorded')
            # Only authenticated withdrawals may cross the stale clock boundary.
            # advance() leaves the stored clock untouched on a rejected event.
            stale = status=='review'
            if stale:
                if not (route=='Out-of-order virtual time' and self.suppressed
                        and self.event.get('kind')=='mail.received'):
                    return dict(disposition='review',reason=route)
                route='mail'
            if route=='schedule' and not getattr(self.binding,'market_metrics',False):
                return dict(disposition='processed',reason='Virtual clock advanced')
            if not self.binding or not hasattr(self.binding,'translate'):
                return dict(disposition='review',reason='Unmapped world channel: '+route)
            mapped=self.binding.translate(self.key[2],route,self.event)
            if mapped is None:
                return dict(disposition='review',reason='Unverified market payload')
            if stale:
                text=mapped.get('payload',{}).get('text')
                if mapped.get('kind')!='disclosure' or not isinstance(text,str) or not withdrawal(text):
                    return dict(disposition='review',reason='Out-of-order virtual time')
            self.event=mapped
        if not self.binding:
            if self.suppressed:
                return dict(disposition='suppress', reason='Withdrawal recorded')
            return dict(disposition='review', reason='No configured market adapter')
        if not self.binding.accepts(self.key[2], self.event):
            return dict(disposition='review', reason='Unsupported or unverified event')
        return dict(disposition='apply')

    def apply(self, state):
        return self.binding.apply(self.key[2], self.event, self.suppressed)

    def plan(self, state):
        self.binding.plan()
        return dict(disposition='dispatch')

    def dispatch(self, state):
        return self.binding.dispatch()

    def stage_receipts(self):
        # The binding supplies durable service IDs, never model-generated tool calls.
        # Re-read the committed local ledger on replay, including after a desk crash.
        provider = getattr(self.binding, 'committed_receipts', None)
        if provider is None:
            return
        run, session = self.key[:2]
        for identity, receipt in provider():
            if not isinstance(identity, str) or not identity or not isinstance(receipt, dict):
                raise ReceiptConflict('Invalid outbound receipt')
            key = json.dumps([run, session, identity], ensure_ascii=False, separators=(',', ':'))
            body = encode(receipt)
            inserted = self.db.execute(
                'INSERT INTO outbound(key,run,session,body) VALUES(?,?,?,?) ON CONFLICT(key) DO NOTHING',
                (key, run, session, body))
            if not inserted.rowcount:
                prior = self.db.execute('SELECT body FROM outbound WHERE key=?', (key,)).fetchone()
                if encode(json.loads(prior[0])) != body:
                    raise ReceiptConflict('Receipt conflict')

    def _attempt(self):
        result = self.graph.invoke({'disposition':'pending'})
        self.stage_receipts()
        return result

    def _failure(self, exc):
        # Only local bindings with durable idempotency keys may be retried.
        # Host time controls polling only. Business decisions use virtual time.
        prior = self.db.execute(
            'SELECT failures FROM worker_retries WHERE run=? AND session=? AND event=?',
            self.key).fetchone()
        failures = (prior[0] if prior else 0) + 1
        cause = type(exc).__name__
        if isinstance(exc, (TimeoutError, ConnectionError)) and failures < 3:
            delay = 2 ** failures
            self.db.execute('INSERT OR REPLACE INTO worker_retries VALUES(?,?,?,?,?,?)',
                            (*self.key, failures, time.time()+delay, cause))
            return dict(disposition='retry', reason=cause, delay=delay)
        reason = str(exc) if isinstance(exc,ReceiptConflict) else 'Worker failure: ' + cause
        self.db.execute('INSERT INTO outbound_holds VALUES(?,?,?,?)', (*self.key, reason))
        return dict(disposition='review', reason=reason)

    def once(self, *, supervised=False):
        # Serialize stop, inbox edits and local work. A crash before commit leaves
        # the event pending. A replay uses the same event and service keys.
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            row = self.db.execute("""
              SELECT i.run,i.session,i.event,i.body,i.disposition,s.brief
              FROM inbox i JOIN sessions s USING(run,session)
              LEFT JOIN processing p USING(run,session,event)
              WHERE s.stopped=0 AND p.result IS NULL AND i.disposition IN ('pending','suppress')
              AND NOT EXISTS (SELECT 1 FROM outbound_holds h WHERE h.run=i.run AND h.session=i.session)
              AND NOT EXISTS (
                SELECT 1 FROM worker_retries r WHERE r.run=i.run AND r.session=i.session
                AND ((r.event=i.event AND r.due>?) OR
                     (r.event!=i.event AND i.disposition!='suppress')))
              ORDER BY (i.disposition='suppress') DESC, i.rowid LIMIT 1
            """, (time.time(),)).fetchone()
            if not row:
                return None
            self.key = row[:3]
            args = json.loads(row[3])
            self.event = args.get('event',args)
            self.suppressed = row[4]=='suppress'
            self.binding = self.bindings.get(self.key[:2])
            if (self.practice_market or self.final_market) and not self.binding:
                from market_week import PracticeMarket, practice, final_market
                brief=json.loads(row[5])
                if (final_market(brief,self.key[0]) if self.final_market else practice(brief)):
                    self.binding=PracticeMarket(self.db,self.key[:2])
            self.db.execute('SAVEPOINT attempt')
            try:
                result = self._attempt()
            except sqlite3.Error:
                # Database failures remain visible to the process supervisor.
                raise
            except Exception as exc:
                if not supervised and not isinstance(exc, ReceiptConflict):
                    raise
                self.db.execute('ROLLBACK TO attempt')
                result = self._failure(exc)
            self.db.execute('RELEASE attempt')
            if result['disposition']=='retry':
                return dict(event=self.key[2],**result)
            self.db.execute('DELETE FROM worker_retries WHERE run=? AND session=? AND event=?',self.key)
            self.db.execute('INSERT INTO processing VALUES(?,?,?,?)',(*self.key,encode(result)))
            self.db.execute('UPDATE inbox SET disposition=? WHERE run=? AND session=? AND event=?',
                            (result['disposition'],*self.key))
            return dict(event=self.key[2],**result)

    def drain(self, limit=100, *, supervised=False):
        results=[]
        for _ in range(limit):
            result=self.once(supervised=supervised)
            if result is None:break
            results.append(result)
        return results


if __name__=='__main__':
    os.umask(0o077)
    folder=Path(__file__).resolve().parents[1]/'traces/swan/state'
    parser=argparse.ArgumentParser()
    profiles=parser.add_mutually_exclusive_group()
    profiles.add_argument('--practice-market',action='store_true')
    profiles.add_argument('--market-final',action='store_true')
    parser.add_argument('--watch',action='store_true')
    parser.add_argument('--db',type=Path,default=folder/'operator.sqlite')
    args=parser.parse_args()
    args.db.parent.mkdir(parents=True,exist_ok=True)
    operator=Operator(args.db)
    try:
        worker=Worker(operator,practice_market=args.practice_market,final_market=args.market_final)
        while True:
            count=len(worker.drain(supervised=args.watch))
            if not args.watch:
                print(encode({'processed':count}))
                break
            if count<100:
                time.sleep(0.5)
    finally:
        operator.db.close()
