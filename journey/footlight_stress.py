"""Run identical cases with the historical optimistic specialist test double."""
from pathlib import Path
import os
import tempfile
from copperline import Proposals
from footlight import load, shift, grade, save, OUT, PINS


def exercise(name):
    os.environ['VERIFLOW_ENGINE']='langgraph'
    world=load('shift')
    results=[]
    for case in world['cases']:
        with tempfile.TemporaryDirectory() as tmp:
            results.append(shift(Path(tmp),world,case,Proposals(None)))
    cases=[grade(*args) for args in zip(results,world['cases'],load('expected'),strict=True)]
    for i,r in enumerate(cases,1):
        print(i,r['failures'] or 'PASS', [e.get('reason') for e in r['trace']['events'] if e['event']=='handoff'])
    path=OUT/(name+'.json')
    if path.exists():raise FileExistsError(path)
    save(path,dict(pins=PINS,engine='langgraph',model='optimistic offline double',
                   passed=sum(not r['failures'] for r in cases),cases=cases))


if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('name',choices=['stress','stress-retest'])
    exercise(parser.parse_args().name)
