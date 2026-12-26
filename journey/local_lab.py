"""Loopback-only Next export and isolated offline campaign runner."""
import argparse
import subprocess
import os
import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock
import sqlite3
import tempfile
import time
from pathlib import Path
from holdout import BASE, ROOT, WORLDS, score
from sales import Meter,selected_engine
from workspace import campaign, Invalid
from atlas import PROFILE, run as portfolio
from breakwater import run as breakwater
from scheduling import SchedulingCycle, SchedulingMarket

PORT=3015
TOPOLOGY=ROOT.parent.parent/'sim-lab'/'topology.mjs'
SESSIONS=ROOT/'traces'/'workspace'/'state'
SITE=ROOT/'console'/'out'
LOCK=Lock()
RESULTS={}
CHALLENGE={}

def simulate(index):
    version='matched' if index<5 else 'revised'
    gw=Meter(BASE/version/str(index+1)/'calls.json',False)
    m=SchedulingMarket(index)
    faults=0
    with tempfile.TemporaryDirectory() as temp:
        c=SchedulingCycle(Path(temp),'change',gw)
        try:
            c.cards=m.cards
            c.mapping={card['id']:card for card in m.cards}
            c.market=m
            for day in range(1,29):
                m.day=day
                if day==2:
                    c.d.external.execute("CREATE TEMP TRIGGER offline BEFORE INSERT ON receipts BEGIN SELECT RAISE(ABORT,'service unavailable'); END")
                try:c.step(day)
                except sqlite3.IntegrityError as exc:
                    if str(exc)!='service unavailable':raise
                    faults+=1
                    c.d.close()
                    c.open()
                    c.step(day)
                if day in (7,14,21):
                    c.d.close()
                    c.open()
            report=c.export()
        finally:
            c.d.close()
    summary=score(m,report,[],faults)
    events=[]
    days=[]
    for e in report['trace']:
        if e['event']=='route':continue
        if e['event']=='daily-report':
            plan=e.pop('plan')
            e.update(selected=len(plan['selected']),capacity=plan['capacity'])
            days.append([e['day'],e['booked'],e['capacity']])
        events.append(e)
    return dict(summary,id=f'local-{index+1}',kind='local',events=events,days=days,
                receipts=report['receipts'],calls=[],requests=0,proof=[])

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs):
        super().__init__(*args,directory=str(SITE),**kwargs)

    def valid_host(self):
        return self.headers.get('Host')==f'127.0.0.1:{PORT}'

    def respond(self,body,status=200):
        payload=json.dumps(body).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json')
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Length',str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if not self.valid_host():return self.send_error(403)
        if self.path=='/api/topology':return self.respond({'available':TOPOLOGY.is_file()})
        if self.path=='/api/atlas':return self.respond(dict(profile=PROFILE,latest=CHALLENGE.get('atlas')))
        if self.path=='/api/breakwater/original':
            return self.respond(json.loads((ROOT/'evals/breakwater-ui.json').read_text()))
        if self.path=='/api/breakwater':
            sample=ROOT/'evals/breakwater-retest.json'
            if 'latest' not in CHALLENGE and sample.is_file():
                return self.respond(json.loads(sample.read_text()))
            return self.respond(CHALLENGE.get('latest'))
        if self.path=='/api/local':return self.respond(list(RESULTS.copy().values()))
        super().do_GET()

    def stream_campaign(self,payload,challenge=False,atlas=False):
        # The graph reloads prior operations. The custom runner reconstructs them.
        # Send their history once and pace only the days the operator has yet to see.
        start=payload.get('fromDay',1) if isinstance(payload,dict) else 1
        if type(start)!=int or not 1<=start<=28:raise Invalid('Invalid starting day.')
        self.send_response(200)
        self.send_header('Content-Type','application/x-ndjson')
        self.send_header('Cache-Control','no-store')
        self.send_header('Connection','close')
        self.end_headers()
        def send(obj):
            self.wfile.write((json.dumps(obj)+'\n').encode())
            self.wfile.flush()
        def emit(frame):
            send(dict(frame,engine=selected_engine()))
            if frame['day']>=start:
                time.sleep(0.38 if len(frame['operations'])>3 else 0.04)
        try:
            if atlas:
                result=portfolio(payload,emit)
                CHALLENGE["atlas"]=result
            else:result=breakwater(payload,emit) if challenge else campaign(payload,emit,session_root=SESSIONS)
            if challenge:CHALLENGE['latest']=result
            result['engine']=selected_engine()
            send(dict(result={k:v for k,v in result.items() if k!='operations'}))
        except Invalid as exc:
            send(dict(error=str(exc)))
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception:
            send(dict(error='Campaign stopped before completion. Check the local operator logs.'))
            import traceback
            traceback.print_exc()

    def do_POST(self):
        if (not self.valid_host() or self.headers.get('Origin')!=f'http://127.0.0.1:{PORT}'
                or self.headers.get('Content-Type')!='application/json'):
            return self.send_error(403)
        if self.path not in ('/api/local','/api/workspace','/api/breakwater','/api/atlas','/api/copperline','/api/operator','/api/topology'):return self.send_error(404)
        workspace=self.path in ('/api/workspace','/api/atlas')
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=(8192 if workspace else 64):raise ValueError()
            n=json.loads(self.rfile.read(length))
            if self.path=='/api/topology':
                if not isinstance(n,str) or n not in json.loads((SITE/'topology/catalog.json').read_text()):
                    raise ValueError()
            elif not workspace and (type(n)!=int or not 1<=n<=len(WORLDS)):raise ValueError()
        except ValueError:
            return self.respond({'error':'Choose a benchmark or fresh world.'},400)
        if not LOCK.acquire(False):return self.respond({'error':'Another simulation is running.'},409)
        try:
            if self.path=='/api/topology':
                if not TOPOLOGY.is_file():
                    return self.respond({'error':'Local simulation lab unavailable.'},409)
                proc=subprocess.run(['node',str(TOPOLOGY),n],cwd=TOPOLOGY.parent,
                                    env={'PATH':os.environ['PATH']},capture_output=True,
                                    text=True,timeout=40,check=True)
                return self.respond(json.loads(proc.stdout))
            if self.path=='/api/operator':
                proc=subprocess.run(['node',str(ROOT/'journey/test_operator_contract.mjs'),'--json'],
                                    cwd=ROOT,env={'PATH':os.environ['PATH']},capture_output=True,
                                    text=True,timeout=45,check=True)
                return self.respond(json.loads(proc.stdout.splitlines()[-1]))
            if self.path=='/api/copperline':
                if selected_engine()!='langgraph':
                    return self.respond({'error':'Start the lab with npm run lab:graph to run Copperline.'},409)
                if n not in (1,2):return self.respond({'error':'Unknown suite.'},400)
                from copperline import run
                return self.respond(run(holdout=n==2))
            if self.path=='/api/atlas':return self.stream_campaign(n,atlas=True)
            if self.path=='/api/breakwater':return self.stream_campaign(n,True)
            if workspace and self.headers.get('Accept')=='application/x-ndjson':
                return self.stream_campaign(n)
            if workspace:return self.respond(campaign(n,session_root=SESSIONS))
            result=simulate(n-1)
            RESULTS[n]=result
            self.respond(result)
        except Invalid as exc:
            self.respond({'error':str(exc)},400)
        except Exception:
            self.respond({'error':'Simulation failed. Check the local operator logs.'},500)
            raise
        finally:
            LOCK.release()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--engine', choices=['custom','langgraph'],default=selected_engine())
    parser.add_argument('--port',type=int,default=PORT)
    args=parser.parse_args()
    PORT=args.port
    os.environ['VERIFLOW_ENGINE']=args.engine
    if args.engine=='langgraph':
        from orchestration.langgraph_runtime import Graph
    print('Workflow engine',args.engine,flush=True)
    if not (SITE/'index.html').exists():raise SystemExit('Build the console first.')
    print(f'VeriFlow local lab at http://127.0.0.1:{PORT}',flush=True)
    ThreadingHTTPServer(('127.0.0.1',PORT),Handler).serve_forever()
