"""Matched retest using the saved first two weeks and fresh isolated service databases."""
import argparse
import json
import tempfile
from pathlib import Path
from learning import BASE,Memory,TERMS,QUESTIONS,Gateway,Recorded,run_week

def compare(folder,gw,write):
    reports=[]
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        memory=Memory(root/'business.sqlite','Meri','change',TERMS,QUESTIONS)
        for week in (1,2):
            row=json.loads((BASE/'1'/f'week-{week}.json').read_text())
            memory.commit(row['plan'],row['counts'])
        for week in (3,4):
            plan=memory.begin(week)
            for mode in ('baseline','staged'):
                work=root/f'{week}-{mode}'
                work.mkdir()
                result=run_week(work,week,gw,plan,mode)
                path=folder/f'{week}-{mode}.json'
                if write:path.write_text(json.dumps(result,indent=2))
                elif result['receipts']!=json.loads(path.read_text())['receipts']:raise RuntimeError('Receipt mismatch')
                reports.append(dict(week=week,mode=mode,booked=result['actual'],
                    withdrawn=sum(r.get('withdrawn',0) for r in result['counts']['small'].values())))
                if mode=='staged':
                    memory.commit(plan,result['counts'])
                    if write:(folder/f'week-{week}.json').write_text(json.dumps(memory.history()[-1],indent=2))
        memory.close()
    print(reports)
    if write:(folder/'summary.json').write_text(json.dumps(reports,indent=2))
    if reports[-1]['withdrawn']>2 or reports[1]['booked']<=reports[0]['booked']:
        raise RuntimeError('Rollout failed')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['live','replay'])
    parser.add_argument('trial',type=int)
    args=parser.parse_args()
    folder=BASE/f'rollout-{args.trial}'
    live=args.mode=='live'
    if live:folder.mkdir(parents=True,exist_ok=False)
    gw=Gateway('nvidia',date_guidance=True) if live else Recorded(folder)
    try:compare(folder,gw,live)
    finally:
        if live:(folder/'calls.json').write_text(json.dumps(gw.calls,indent=2,ensure_ascii=False))
