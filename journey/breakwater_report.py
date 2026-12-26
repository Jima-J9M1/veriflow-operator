"""Run the full challenge suite offline, keeping the original UI export intact."""
from breakwater import run
from sales import ROOT,save

def report():
    rows=[]
    for seed in range(1,11):
        result=run(seed)
        rows.append({k:result[k] for k in ('seed','checks','diagnostics','passed','counts','booked','cacheMiss')})
        print(seed,result['counts'],result['diagnostics'],flush=True)
    save(ROOT/'evals/breakwater-suite.json',rows)
    if not all(row['passed'] for row in rows):raise SystemExit('Breakwater regression detected')

if __name__=='__main__':report()
