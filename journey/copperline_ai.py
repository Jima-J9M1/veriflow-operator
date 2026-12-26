"""Record free proposals or replay them offline through the same LangGraph world."""
import argparse
import json
import os

from copperline import OUTPUT, Proposals, run, save
from intelligence import Gateway, Hold, digest, prompt, validate


class Trial:
    def __init__(self, provider, mode, path=None):
        self.path = path or OUTPUT / f'{provider}-v2-calls.json'
        self.gateway = Gateway(provider, date_guidance=True)
        self.gateway.limit = 54
        self.recording = mode != "replay"
        self.index = 0
        if mode == 'record':
            if self.path.exists():
                raise FileExistsError(self.path)
            self.rows = []
        else:
            self.rows = json.loads(self.path.read_text())

        self.saved = len(self.rows)

    def predict(self, role, ctx):
        g = self.gateway
        key = digest([g.provider, prompt(role, ctx)])
        if self.recording and self.index == len(self.rows):
            start = len(g.calls)
            row = dict(request=key, role=role)
            try:
                answer, request, reused = g.predict(role, ctx)
                assert request == key
                row.update(answer=answer, reused=reused)
            except Hold as exc:
                row.update(hold=str(exc))
            row['attempts'] = g.calls[start:]
            self.rows.append(row)
            save(self.path, self.rows)
            print(len(g.calls), role, row.get('hold', row.get('answer', {}).get('choice')), flush=True)
            if not g.cache and (g.disabled or row.get('hold') == 'Gateway unavailable'
                                or all('error' in a for a in g.calls)):
                raise SystemExit('No working provider response. Check the trial journal.')
        else:
            if self.index >= len(self.rows):
                raise SystemExit('Incomplete journal. Resume recording before replay.')
            row = self.rows[self.index]
            if (row['role'], row['request']) != (role, key):
                raise SystemExit('Replay diverged at request ' + str(self.index))
        self.index += 1
        if self.recording and self.index <= self.saved:
            g.calls.extend(row['attempts'])
            if 'answer' in row:
                g.cache[key] = row['answer']
            if row.get('hold') == 'Provider disabled for this trial':
                g.disabled = True
        if 'hold' in row:
            raise Hold(row['hold'])
        return validate(role, ctx, row['answer']), key, row['reused']

    def factory(self, fault):
        trial = self

        class Specialist(Proposals):
            def predict(self, role, ctx):
                if role == 'discovery' and fault in ('inference', 'evidence'):
                    return super().predict(role, ctx)
                self.calls.append(role)
                return trial.predict(role, ctx)

        return Specialist(fault)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['record', 'resume', 'replay'])
    parser.add_argument('--provider', choices=['nvidia', 'openrouter'], default='nvidia')
    args = parser.parse_args()
    os.environ['VERIFLOW_ENGINE'] = 'langgraph'
    trial = Trial(args.provider, args.mode)
    results = {}
    for suite in ('retest', 'holdout'):
        results[suite] = run(suite == 'holdout', trial.factory, args.provider, version=2)
        if any('error' in case['trace'] for case in results[suite]['cases']):
            raise SystemExit('Simulation exception. No score recorded.')
    if trial.index != len(trial.rows):
        raise SystemExit('Unused recorded proposals')
    path = OUTPUT / f'{args.provider}-v2-results.json'
    if trial.recording:
        if path.exists():
            raise FileExistsError(path)
        save(path, results)
    else:
        original = json.loads(path.read_text())
        def outcomes(report):
            return [(r['id'], r.get('checks'), r['failures'], r['trace'].get('receipts'))
                    for group in report.values() for r in group['cases']]
        if outcomes(original) != outcomes(results):
            raise SystemExit('Replay changed checks or receipts')
        print('Matched recorded checks and receipts')
    return int(any(group['passed'] != group['total'] for group in results.values()))


if __name__ == '__main__':
    raise SystemExit(main())
