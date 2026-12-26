"""Plan one booking's evidence requests. The service adapter owns all authority."""
import json
import sys
from typing import TypedDict
from langgraph.graph import StateGraph, START, END


class State(TypedDict, total=False):
    missing: list[str]
    attempted: list[str]
    available: list[str]
    action: str
    remote: bool
    model: bool
    source: str
    hold: bool
    progress: bool


def build(exchange):
    def assess(s):
        missing=set(s['missing'])
        tried=s['attempted']
        candidates=[]
        buyer=missing & {'contact','signer','qualification'}
        if buyer:
            candidates.append('buyer')
            if s['remote']:
                candidates.append('refresh')
                if 'buyer' in tried and s['progress'] and len(buyer)==1:
                    candidates.insert(0,'verify_'+next(iter(buyer)))
        if 'price' in missing:
            if s['remote']:candidates.append('policy')
            candidates.append('price')
        available=[option for option in candidates if option not in tried]
        return {'available':[] if s['hold'] or len(tried)>=4 else available}

    def choose(s):
        allowed=s['available']
        action=allowed[0]
        source='rules'
        if s['model'] and len(allowed)>1:
            advice=exchange(dict(kind='suggest',missing=s['missing'],allowed=allowed))
            if advice.get('action') in allowed:
                action=advice['action']
                source='NVIDIA'
            else:
                source='rules after unavailable or invalid suggestion'
        return dict(action=action,source=source,model=s['model'] and len(allowed)==1)

    def collect(s):
        result=exchange(dict(kind='collect',action=s['action'],source=s['source'],
                             allowed=s['available'],missing=s['missing']))
        return dict(missing=result['missing'],attempted=s['attempted']+[s['action']],
                    hold=result['hold'],progress=bool(set(s['missing'])-set(result['missing'])))

    graph=StateGraph(State)
    graph.add_node('assess',assess)
    graph.add_node('choose',choose)
    graph.add_node('collect',collect)
    graph.add_edge(START,'assess')
    graph.add_conditional_edges('assess',lambda s:'choose' if s['available'] else END,['choose',END])
    graph.add_edge('choose','collect')
    graph.add_edge('collect','assess')
    return graph.compile()


def exchange(request):
    print(json.dumps(request),flush=True)
    return json.loads(input())


if __name__=='__main__':
    initial=json.loads(input())
    final=build(exchange).invoke(dict(**initial,attempted=[],hold=False,progress=False))
    print(json.dumps(dict(kind='done',attempted=final['attempted'],missing=final['missing'],hold=final['hold'])))
