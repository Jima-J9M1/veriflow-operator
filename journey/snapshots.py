"""Build the owner-facing, aggregate-only series from the archived experiment."""
import json
import tempfile
from pathlib import Path
from business_memory import Memory,ARMS,GROUPS
from learning import BASE,TERMS,QUESTIONS,ROOT

def export():
    output=ROOT/'memory'/'learning-1'
    output.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        for week in range(1,5):
            source=BASE/('1' if week<3 else 'rollout-1')
            mode='experiment' if week<3 else 'staged'
            row=json.loads((source/f'week-{week}.json').read_text())
            report=json.loads((source/f'{week}-{mode}.json').read_text())
            db=Memory(Path(tmp)/'memory.sqlite','Meri','change',TERMS,QUESTIONS)
            try:
                db.commit(row['plan'],row['counts'])
                actual=sum(row['counts'][g][a].get('booked',0) for g in GROUPS for a in ARMS)
                if actual!=report['actual'] or row['counts']!=report['counts']:raise ValueError('Mismatched outcomes')
                summary=dict(**row,mode=mode,forecast=report['forecast'],bookings=actual,
                             error=round(actual-report['forecast'],2),source=str(source.relative_to(ROOT)/f'week-{week}.json'))
                if week>=3:
                    control=json.loads((source/f'{week}-baseline.json').read_text())
                    summary['baseline_bookings']=control['actual']
                (output/f'week-{week}.json').write_text(json.dumps(summary,indent=2)+'\n')
            finally:db.close()
        db=Memory(Path(tmp)/'memory.sqlite','Meri','change',TERMS,QUESTIONS)
        try:
            plan=db.begin(5)
            if plan['choices']['small']['reason']!='rollback after decline':raise ValueError('Rollback missing')
            (output/'next-plan.json').write_text(json.dumps(plan,indent=2)+'\n')
        finally:db.close()
    print('Four aggregate weekly snapshots restored. Next small-company opening reverted to scope.')

if __name__=='__main__':export()
