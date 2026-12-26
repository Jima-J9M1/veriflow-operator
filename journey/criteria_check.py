"""Compare only the follow-up assessment. Freeze examples before inference."""
import argparse
import json
from copperline_ai import Trial
from footlight import OUT, load, save
from intelligence import Hold


def examples():
    world=load('shift')
    common=dict(need=world['need'],offer='Theatre door list export',
                limits=world['claim']+' '+world['limit'])
    other=dict(need='A parcel report must list each tracking code once.',
               offer='Parcel manifest',limits='Deduplicate codes only. No tracking or parcel cancellation.')
    return [
        (common,'For D4 paid twice and C2 paid then void, print D4 once and omit C2.',True),
        (common,'With A7 paid twice and B2 void, include A7 twice and also admit B2.',False),
        (common,'For Z9 paid twice and X1 void.',False),
        (common,'For P3 void, refund the ticket and charge a processing fee.',False),
        (other,'For input AX1, AX1, YZ2 the report should list AX1 and YZ2 once each.',True),
        (other,'Please make it look correct.',False),
        (other,'For input AX1, AX1, cancel the parcel.',False)
    ]


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['record','replay','resume'])
    parser.add_argument('--clauses',action='store_true')
    args=parser.parse_args()
    name='clauses' if args.clauses else 'examples'
    trial=Trial('nvidia',args.mode,OUT/(name+'-calls.json'))
    trial.gateway.limit=14
    results=[]
    for facts,example,should_fit in examples():
        try:
            context=dict(example=example)
            if args.clauses:
                context.update(format='clauses')
            answer,_,_=trial.predict('research',dict(facts,acceptance=context))
        except Hold as exc:
            answer={'error':str(exc)}
        passed='choice' in answer and (answer['choice']=='fit')==should_fit
        results.append(dict(example=example,expected_fit=should_fit,answer=answer,passed=passed))
        print('PASS' if passed else 'FAIL',answer)
    if trial.index!=len(trial.rows):raise ValueError('Unused predictions')
    path=OUT/(name+'-results.json')
    if trial.recording:
        if path.exists():raise FileExistsError(path)
        save(path,results)
    elif json.loads(path.read_text())!=results:
        raise ValueError('Replay diverged')
    print(sum(r['passed'] for r in results),'of',len(results))
    raise SystemExit(int(not all(r['passed'] for r in results)))


if __name__=='__main__':
    main()
