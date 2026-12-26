"""Fill missing synthetic discovery requests from the archived Breakwater trace."""
import argparse
import json
from pathlib import Path
from intelligence import Gateway, Hold, prompt
from desk import ROOT,digest
from sales import save,Meter

LEDGER=ROOT/'evals'/'discovery-free.json'

def refresh(source):
    trace=json.loads(source.read_text())
    previous=Meter(LEDGER,False)
    gateway=Gateway('nvidia')
    gateway.limit=4
    gateway.cache.update(previous.g.cache)
    seen=set()
    for op in trace['operations']:
        if op['unit']!='model' or op['state']!='review' or op['input']['role']!='discovery':continue
        ctx=op['input']['context']
        if set(ctx)!={'text'} or not isinstance(ctx['text'],str) or len(ctx['text'].encode())>1300:
            raise ValueError('Expected one short synthetic buyer reply')
        key=digest(['nvidia',prompt('discovery',ctx)])
        if key in seen:continue
        seen.add(key)
        try:
            answer,_,cached=gateway.predict('discovery',ctx)
            print('Cached' if cached else 'Generated',answer)
        except Hold:
            print('No validated answer', [r.get('error','invalid output') for r in gateway.calls])
            raise
    if gateway.calls:save(LEDGER,previous.calls+gateway.calls)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',nargs='?',type=Path,default=ROOT/'evals/breakwater-ui.json',
                        help='Synthetic Breakwater export. Sends uncached discovery text to the configured free NVIDIA adapter.')
    refresh(parser.parse_args().source)
