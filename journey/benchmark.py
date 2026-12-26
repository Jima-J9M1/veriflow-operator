"""Explicit free-provider benchmark. All records are synthetic."""
import argparse
import json
from intelligence import Gateway
from run import ROOT, CASES, run

def main():
    if not __debug__:
        raise SystemExit('Benchmark requires Python assertions')
    parser=argparse.ArgumentParser()
    parser.add_argument('provider',choices=['nvidia','openrouter'])
    parser.add_argument('trial',type=int)
    args=parser.parse_args()
    path=ROOT/'evals'/'agents'/f'{args.provider}-{args.trial}'
    path.mkdir(parents=True,exist_ok=False)
    gateway=Gateway(args.provider)
    results={}
    for case in CASES:
        try:
            evidence=run(case,gateway)
            (path/(case+'.json')).write_text(json.dumps(evidence,indent=2,ensure_ascii=False)+'\n')
            results[case]='passed'
        except Exception as e:
            results[case]=type(e).__name__+' '+str(e)[:130]
        print(case,results[case],len(gateway.calls),flush=True)
        (path/'calls.json').write_text(json.dumps(gateway.calls,indent=2,ensure_ascii=False)+'\n')
        (path/'results.json').write_text(json.dumps(results,indent=2)+'\n')
        if gateway.disabled or (len(gateway.calls)>=4 and not gateway.cache):break
    if len(results)!=len(CASES) or any(r!='passed' for r in results.values()):raise SystemExit(1)
if __name__=='__main__':main()
