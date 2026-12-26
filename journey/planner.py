"""One writer. Rebuild priorities from public leads, disclosed facts and durable receipts."""
from dataclasses import dataclass, asdict
from desk import digest

@dataclass(frozen=True)
class Goal:
    target:int=6
    horizon:int=28
    normal:int=2
    maximum:int=4

INTRO='Could you introduce the decision maker and share one testable software change, budget and timing?'

class Planner:
    def __init__(self,desk,cards,goal=Goal()):
        self.d=desk
        self.cards={c['id']:c for c in cards}
        self.goal=goal

    def next_question(self,account,state,day):
        return None

    def ask(self,account,state,action):
        raise ValueError('Unknown question')

    def awaiting_approval(self,account,terms):
        request=self.d.read('approval/'+account)
        return bool(request and request['terms']==terms)

    def request_approval(self, account, terms):
        d = self.d
        if not self.awaiting_approval(account, terms):
            d.write('approval/'+account, dict(day=d.day, terms=terms))
            d.log('approval-request', account=account, terms=terms)

    def plan(self,day):
        d,g=self.d,self.goal
        if day!=d.day or not 1<=day<=g.horizon:raise ValueError('Invalid planning day')
        key=f'plan/{day}'
        saved=d.read(key)
        if saved:return saved
        accounts={k:d.read(k,{}) for k in self.cards}
        booked=d.booking_count(accounts) if hasattr(d,'booking_count') else sum(bool(a.get('booked')) for a in accounts.values())
        gap=max(0,g.target-booked)
        behind=booked*g.horizon<g.target*(day-1)
        capacity=g.maximum if behind else g.normal
        if d.read('paused'):capacity=0
        queue=[]
        terms=d.read('terms')
        for k,a in accounts.items():
            if a.get('booked') or a.get('review') or a.get('allowed') is False:continue
            if not a:
                if gap or d.read('complete-coverage',False):queue.append((4,0,k,'discover'))
                continue
            question=self.next_question(k,a,day)
            if question:
                priority,action=question
                queue.append((priority,a['opened'],k,action))
                continue
            if a.get('waiting_until'):
                if day>=a['waiting_until'] and a.get('due'):
                    queue.append((1,a['waiting_until'],k,'resume'))
                continue
            if a.get('fit')!='fit' or a.get('budget',0)<terms['cents']:continue
            if a.get('requested') and a.get('quoted')!=terms and not self.awaiting_approval(k,terms):
                queue.append((0 if a.get('quoted') else 2,a['opened'],k,'ask_owner'))
        ordered=[dict(account=k,action=action,priority=priority,since=since)
                 for priority,since,k,action in sorted(queue)]
        plan=dict(day=day,goal=asdict(g),booked=booked,gap=gap,behind=behind,
                  capacity=capacity,terms=terms,queue=ordered,selected=ordered[:capacity])
        with d.db:d.write(key,plan)
        return plan

    def execute(self,plan):
        d=self.d
        if d.read(f'plan/{d.day}')!=plan:raise ValueError('Stale or altered plan')
        for task in plan['selected']:
            k,action=task['account'],task['action']
            key='task/'+digest([d.day,k,action])
            a=d.read(k,{})
            if d.read(key) or d.read('paused') or a.get('review') or a.get('booked') or a.get('allowed') is False:continue
            if action=='resume':
                if a.get('due') and a['due']<=d.day:
                    d.event(d.day,key,'timer',k,'tick')
            with d.db:
                if action=='discover' and not a:
                    card=self.cards[k]
                    d.write(k,dict(person=card['lead'],company=card['company'],allowed=True,opened=d.day))
                    d.stage(k,'discovery',text=INTRO)
                elif action=='ask_owner' and plan['terms']==d.read('terms') and a.get('requested') and a.get('budget',0)>=plan['terms']['cents']:
                    # A saved plan can outlive the creation of a matching request.
                    self.request_approval(k,plan['terms'])
                elif action.startswith('ask/'):
                    self.ask(k,a,action)
                d.write(key,True)
        d.drain()
