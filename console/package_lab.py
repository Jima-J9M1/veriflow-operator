"""Bundle the static site with a standalone loopback runner and synthetic inputs."""
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
from tempfile import TemporaryDirectory
import subprocess,sys

root=Path(__file__).resolve().parents[1]
dest=root.parents[1]/'VeriFlow-Explorer.zip'
with ZipFile(dest.with_suffix('.tmp'),'w',ZIP_DEFLATED) as z:
    z.writestr('serve.py',"""import runpy,sys
from pathlib import Path
folder=Path(__file__).resolve().parent/'lab'/'journey'
sys.path.insert(0,str(folder))
runpy.run_path(str(folder/'local_lab.py'),run_name='__main__')
""")
    z.writestr('README.txt','Extract the entire archive. Run python3 serve.py with Python 3.11 or newer and open http://127.0.0.1:3015 . Choose Atlas Systems for three simulated markets, choose Workspace to configure and approve a simulated campaign, or choose Soundings and press Run locally. No external inference. Stop with Ctrl+C.\n')
    for path in (root/'console/out').rglob('*'):
        if path.is_file():z.write(path,'lab/'+str(path.relative_to(root)))
    for path in ['market/atlas.json','evals/atlas-free.json','evals/breakwater-ui.json','evals/breakwater-retest.json','evals/discovery-free.json','market/products.json','market/owner.json','market/public-cards.json','market/teams.json','journey/agents.json','journey/scope.json']:
        z.write(root/path,'lab/'+path)
    for module in 'atlas breakwater business_memory channels consent desk discovery holdout intelligence local_lab market_adapter owner_discovery planner registry runtime sales scheduling workspace workspace_trace'.split():
        z.write(root/f'journey/{module}.py',f'lab/journey/{module}.py')
    for ledger in ('change-2','review-1'):
        rel=f'traces/{ledger}/calls.json'
        z.write(root/rel,'lab/'+rel)
    for n in range(1,11):
        rel=f'evals/blind/{"matched" if n<=5 else "revised"}/{n}/calls.json'
        z.write(root/rel,'lab/'+rel)
    proof='2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/audit/swan-third/debrief.json'
    z.write(root.parent/proof,proof)
with TemporaryDirectory() as temp:
    with ZipFile(dest.with_suffix('.tmp')) as z:z.extractall(temp)
    subprocess.run([sys.executable,'-c','from local_lab import simulate,campaign,portfolio,PROFILE; assert len(portfolio(PROFILE)["cases"])==150; assert simulate(0)["qualified"]==11; assert campaign(dict(config=dict(company="Test",owner="Meri",mode="manual",product="change",target=1,price=480,limit=8,audience="single")))["waiting"][0]["kind"]=="quote"'],cwd=Path(temp)/'lab/journey',check=True)
dest.with_suffix('.tmp').replace(dest)
