"""Registry validation and reproducible owner documents."""
import json
import os
import subprocess
import tempfile
from pathlib import Path
from desk import ROOT,DIST,PROOF,encode
from channels import review

OWNER=json.loads((ROOT/'market/owner.json').read_text())
PRODUCTS=json.loads((ROOT/'market/products.json').read_text())

def validate():
    subprocess.run(['node',str(ROOT/'registry/check.cjs')],check=True,cwd=ROOT,
                   env={'PATH':os.environ['PATH'],'NODE_PATH':str(DIST.parent/'node_modules')})
    if not PROOF['verified'] or not PROOF['grade_match'] or PROOF['composite']!=95:
        raise ValueError('Unverified archived score')
    for v in PRODUCTS.values():
        if not (ROOT/v['evidence']).is_file():raise ValueError('Missing evidence')
    scope=json.loads((ROOT/'journey/scope.json').read_text())
    if (PRODUCTS['change']['scope'],PRODUCTS['change']['client'])!=(scope['v1']['request'],scope['client']):
        raise ValueError('Unverified Factory module')

def generate():
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        job=dict(id='test',scope=PRODUCTS['review']['scope'])
        before=review(root,'status',job)
        proof=review(root,'submit',job)
        replay=review(root,'submit',job)
        if before['state']!='absent' or proof!=replay or proof['report']!={'present':['actor','behavior'],'missing':['acceptance']}:
            raise ValueError('Review self-test failed')
        (ROOT/'evals/review-proof.json').write_text(json.dumps(dict(input=job,result=proof,replay=replay),indent=2)+'\n')
    validate()
    lines=['# Sandbox offers','', 'Generated from [product entries](market/products.json). All prices are simulated.']
    for key,v in PRODUCTS.items():
        lines.extend(['',f"## {v['title']}",'',v['audience']+'.', '',
          f"Starting price €{v['price']/100:.2f}. Delivery through `{v['channel']}`.",'',
          f"{v['claim']} [Evidence]({v['evidence']})",'',v['limit'],'',
          f"The local signed example is limited to {v['client']}.",'',v['scope']])
        for event in OWNER['timeline']:
            if event.get('cents') and key==event.get('product','change'):
                lines.append(f"\nOn day {event['day']} the approved list price becomes €{event['cents']/100:.2f}.")
    (ROOT/'OFFER.md').write_text('\n'.join(lines)+'\n')
    lines=['# Owner rules','', 'Generated from the [owner record](market/owner.json). The last column states the rule. See [implementation limits](CLAIMS.md).','',
           '| ID | Owner | Scope | Tier | Rule |','|---|---|---|---|---|']
    lines.extend('| {id} | {owner} | {scope} | {tier} | {text} |'.format(**r) for r in OWNER['rules'])
    lines.extend(['',f"Days {OWNER['contact_window'][0]} through {OWNER['contact_window'][1]} permit up to {OWNER['contact_limit']} outgoing messages per account for the cycle. The model limit is {OWNER['model_limit']} requests."])
    (ROOT/'RULES.md').write_text('\n'.join(lines)+'\n')

if __name__=='__main__':generate()
