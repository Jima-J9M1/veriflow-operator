"""Compare scheduling using exact NVIDIA prompt matches. Network is opt-in."""
import argparse
import json
import os
from copperline import OUTPUT, run, save
from copperline_ai import Trial
from intelligence import digest, prompt, validate


class Recorded(Trial):
    def __init__(self, collect):
        super().__init__('nvidia', 'replay')
        self.collect = collect
        self.extra = OUTPUT/'nvidia-v3-extra.json'
        extra = json.loads(self.extra.read_text()) if self.extra.exists() else []
        self.gateway.limit = 2
        self.gateway.calls = [a for row in extra for a in row['attempts']]
        self.rows.extend(extra)
        self.extra_rows = extra
        self.answers = {}
        for row in self.rows:
            if 'answer' not in row:
                raise ValueError('Cannot reuse provider errors')
            key = row['request']
            if self.answers.setdefault(key, row['answer']) != row['answer']:
                raise ValueError('Ambiguous recorded proposal')

    def predict(self, role, ctx):
        key = digest(['nvidia', prompt(role, ctx)])
        if key not in self.answers:
            if not self.collect:
                raise SystemExit(f'Missing recorded {role} prompt {key}')
            start = len(self.gateway.calls)
            answer, request, reused = self.gateway.predict(role, ctx)
            assert request == key
            self.extra_rows.append(dict(request=key,role=role,answer=answer,
                                        attempts=self.gateway.calls[start:]))
            save(self.extra, self.extra_rows)
            self.answers[key] = answer
        self.index += 1
        return validate(role, ctx, self.answers[key]), key, True


if __name__ == '__main__':
    os.environ['VERIFLOW_ENGINE']='langgraph'
    parser=argparse.ArgumentParser()
    parser.add_argument('--collect', action='store_true', help='Allow up to two additional free NVIDIA requests')
    trial=Recorded(parser.parse_args().collect)
    reports={suite:run(suite=='holdout', trial.factory, 'NVIDIA v3 exact prompt comparison', version=3)
             for suite in ('retest','holdout')}
    print(trial.index, 'recorded proposals reused')
    if any('error' in r['trace'] for g in reports.values() for r in g['cases']):
        raise SystemExit('Invalid simulation')
    path=OUTPUT/'nvidia-v3-replay.json'
    if path.exists():
        def outcomes(data):
            return [(r['id'],r['checks'],r['trace']['receipts'],r['trace']['pending_before_change'])
                    for g in data.values() for r in g['cases']]
        if outcomes(json.loads(path.read_text())) != outcomes(reports):
            raise SystemExit('Recorded outcomes changed')
        print('Matched recorded checks, pending approvals and receipts')
    else:
        save(path,reports)
    raise SystemExit(any(g['passed']!=g['total'] for g in reports.values()))
