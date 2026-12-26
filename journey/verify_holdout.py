"""Offline verification of the original operator and revised trial cases."""
import json, tempfile, zipfile, subprocess, sys, hashlib
from pathlib import Path
from collections import Counter
from sales import ROOT,save
from holdout import BASE,Market,score

def restore(version,variant,ids):
    # Restore the actual frozen source tree independently of the active operator.
    with tempfile.TemporaryDirectory(dir=ROOT.parent) as temp:
        root=Path(temp)
        files=json.loads((BASE/(version+'.json')).read_text())
        with zipfile.ZipFile(BASE/(version+'.zip')) as z:
            for key,sha in files.items():
                dest=root/key
                if not dest.resolve().is_relative_to(root):raise ValueError('Invalid path')
                dest.parent.mkdir(exist_ok=True,parents=True)
                content=z.read(key)
                if hashlib.sha256(content).hexdigest()!=sha:raise ValueError('Source mismatch')
                dest.write_bytes(content)
        output=root/'evals'/'blind'
        output.mkdir(parents=True)
        (output/(version+'.json')).write_text(json.dumps(files))
        (output/variant).symlink_to(BASE/variant,target_is_directory=True)
        (root/'journey'/'holdout.py').write_bytes((ROOT/'journey'/'holdout.py').read_bytes())
        subprocess.run([sys.executable,'journey/holdout.py','replay',variant,*map(str,ids)],cwd=root,check=True)

def evaluate():
    restore('frozen','baseline',range(1,6))
    for version,ids in [('matched',range(1,6)),('revised',range(6,11))]:
        restore('revised',version,ids)
        # Also prove the active operator produces identical outcomes on these inputs.
        from holdout import run
        for n in ids:run(n-1,version,False)
    summary={}
    for version in ['baseline','matched','revised']:
        rows=[json.loads(p.read_text()) for p in sorted((BASE/version).glob('*/score.json'))]
        if len(rows)!=5:raise RuntimeError('Incomplete trial')
        c=Counter(reason for r in rows for case in r['cases'] for reason in case['issues'])
        summary[version]=dict(runs=len(rows),goals=sum(r['goal'] for r in rows),passed=sum(r['passed'] for r in rows),
          contacts=sum(r['contacted'] for r in rows),qualified=sum(r['qualified'] for r in rows),
          unsafe=sum(r['unsafe'] for r in rows),requests=sum(r['requests'] for r in rows),issues=dict(c))
    save(BASE/'comparison.json',summary)
    print(summary)
if __name__=='__main__':evaluate()
