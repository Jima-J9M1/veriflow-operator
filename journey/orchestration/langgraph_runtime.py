"""SQLite-backed daily graph. Store only workflow progress and opaque review identity."""
import sqlite3
from typing import TypedDict
from langgraph.checkpoint.sqlite import SqliteSaver
from langgraph.graph import StateGraph, START, END
from langgraph.types import Command, interrupt
from intelligence import Hold
from .custom import pending_review


class State(TypedDict):
    day: int
    review: str | None
    phase: str
    requests: list[str]


def coordinator(cycle):
    """Tie the saver to the current desk so reopening the desk also reopens the graph."""
    desk = cycle.d
    if not hasattr(desk, 'graph'):
        desk.graph_db = sqlite3.connect(cycle.work / 'graph.sqlite', check_same_thread=False)
        desk.graph = Graph(cycle, SqliteSaver(desk.graph_db))
    return desk.graph


class Graph:
    def __init__(self, cycle, saver):
        self.cycle = cycle
        self.config = {'configurable': {'thread_id': 'sales-' + cycle.product}}
        graph = StateGraph(State)
        graph.add_node('review_gate', self.review_gate)
        graph.add_node('owner', self.owner)
        graph.add_node('approvals', self.approvals)
        graph.add_node('owner_input', self.owner_input)
        graph.add_node('replies', self.replies)
        graph.add_node('plan', self.plan)
        graph.add_edge(START, 'review_gate')
        graph.add_edge('review_gate', 'owner')
        graph.add_conditional_edges('owner', self.route, ['approvals', 'plan'])
        graph.add_conditional_edges('approvals', self.after_approvals, ['owner_input', 'replies'])
        graph.add_edge('owner_input', 'approvals')
        graph.add_edge('replies', 'plan')
        graph.add_edge('plan', END)
        self.app = graph.compile(checkpointer=saver)

    def review_gate(self, state):
        if state['review']:
            expected = pending_review(self.cycle, state['review'])
            if interrupt(expected) != expected:
                raise Hold('Approval request changed')
        return {'phase': 'ready'}

    def owner(self, state):
        self.cycle.apply_owner_timeline(state['day'])
        return {'phase': 'terms applied'}

    def route(self, state):
        return 'plan' if self.cycle.d.read('paused') else 'approvals'

    def approvals(self, state):
        self.cycle.decisions(state['day'])
        requests = [q['id'] for q in getattr(self.cycle, 'waiting', ())]
        return {'phase': 'waiting for owner' if requests else 'decisions applied',
                'requests': requests}

    def after_approvals(self, state):
        return 'owner_input' if state['requests'] else 'replies'

    def owner_input(self, state):
        ids = interrupt(state['requests'])
        if not ids or not set(ids) <= set(state['requests']):
            raise Hold('Unexpected owner response')
        # Only opaque identifiers enter the checkpoint. Campaign.request verifies
        # each decision against the current buyer, amount, scope and day.
        return {'phase': 'owner responded', 'requests': []}

    def replies(self, state):
        self.cycle.process_replies()
        return {'phase': 'replies processed'}

    def plan(self, state):
        # A process may die after the business commit but before graph persistence.
        if self.cycle.d.read('complete', 0) < state['day']:
            self.cycle.plan_and_checkpoint(state['day'])
        return {'phase': 'committed'}

    def step(self, day, review=None, resume=None):
        with self.cycle.day_guard(day):
            return self.advance(day, review, resume)

    def advance(self, day, review=None, resume=None):
        """Caller holds the workspace day lock."""
        desk = self.cycle.d
        if desk.switch.exists():
            raise Hold('Operator stopped')
        prior = self.app.get_state(self.config)
        if prior and prior.next and prior.values['day'] == day:
            if prior.values['review'] != review:
                raise Hold('Review context changed')
            if prior.interrupts and prior.next == ('owner_input',):
                ids = sorted(self.cycle.answers)
                if not ids or not set(ids) <= set(prior.values['requests']):
                    raise Hold('Owner response does not match the pending requests')
                data = Command(resume=ids)
            elif prior.interrupts:
                expected = pending_review(self.cycle, review)
                if prior.interrupts[0].value != expected:
                    raise Hold('Approval request changed')
                if resume is None:
                    return expected
                if resume != expected:
                    raise Hold('Wrong resume token')
                data = Command(resume=resume)
            elif resume is not None:
                raise Hold('No interrupted approval')
            else:
                data = None  # restart the unfinished node from its checkpoint
        else:
            if resume is not None:
                raise Hold('Unexpected resume')
            if prior and prior.next:
                if prior.values['day'] != day-1 or prior.next != ('plan',):
                    raise Hold('Inconsistent workflow checkpoint')
                self.app.invoke(None, self.config, durability='sync')
            data = {'day': day, 'review': review, 'phase': 'start', 'requests': []}
        result = self.app.invoke(data, self.config, durability='sync')
        if result.get('__interrupt__'):
            return result['__interrupt__'][0].value
        if desk.read('complete') != day:
            raise RuntimeError('Missing day commit')
