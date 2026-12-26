"""Build local Swan authoring templates. Resolve pins only with the assignment connection."""
from random import Random
from market import teams, save, products
from incidents import cases

nodes={}
edges=[]
def group(team,owner,lines):
    for line in lines.splitlines():
        key,kind,label=line.split('|')
        nodes[key]=(kind,team,owner,label)

group('Sales','Meri','''lead|service|Lead agent, qualified calls against target
research|worker|Research agent, decision maker and need
outreach|worker|Outreach agent, one approved contact at a time
conversation|worker|Conversation agent, objections and commitments
delivery|worker|Pilot agent, signed scope and order tracking
registry|table|Agent roles, permissions and context budgets
context|service|Scoped context assembly, current offer and evidence
memory|service|Prospect and organization memory lookup
checkpoint|postgres|Durable task ledger and restart checkpoints
pipeline|table|Prospect stage, next step and commitments
scheduler|worker|Heartbeat, due tasks and memory compaction
model|external_api|Model provider with per-agent budgets''')
group('Commercial','Meri','''owner|ui_app|Owner console, goals and stop control
approvals|queue|Signed decisions scoped to action, revision and buyer
products|table|Registered products and current approved terms
evidence|knowledge_base|Capability claims and repository evidence
change|service|Verified software change service
review|service|Specification heading review, local checklist
factory|external_api|Week 2 Factory v1 orders and order status
reports|dashboard|Owner funnel and cost report''')
group('Market','Lio','''mail|external_api|Sandbox mail and opt-out replies
calendar|external_api|Owner calendar and available appointments
inbox|queue|Inbound webhooks and delivery attempts
outbox|outbox|Scheduled customer messages
consent|table|Canonical person and alias suppression ledger''')
group('Assurance','Sana','''policy|gate|Policy tier and dispatch authorization
audit|audit_log|Trigger, context sources, costs and decision trace
evals|scheduled_job|Regression replay before release
identity|service|Service identities and credential scopes
budget|stats_board|Daily usage and model cost limits
stop|gate|Stop switch checked immediately before effects''')
for t in teams[:10]:
    group('Companies',t['people'][0]['name'],t['id']+'|external_api|'+t['company']+' · '+t['builds'])
def link(source,targets,kind='query',protocol='http'):
    for target in targets.split():
        assert source in nodes and target in nodes
        edges.append({'id':'link-'+str(len(edges)+1),'from':dict(component=source,port='out'),'to':dict(component=target,port='in'), 'protocol':protocol,'kind':kind})
link('owner','approvals products stop reports')
link('lead','registry pipeline research outreach conversation delivery')
link('products','change review evidence')
link('change','factory','query','mcp')
link('context','products evidence registry memory consent pipeline')
link('memory','checkpoint')
link('scheduler','checkpoint pipeline lead')
link('mail','inbox','stream','webhook')
link('inbox','conversation scheduler','stream','sqs')
link('conversation','consent memory')
link('research','memory')
link('delivery','checkpoint')
for a in ['lead','research','outreach','conversation','delivery']:
    link(a,'context model policy audit')
link('policy','approvals identity budget consent stop')
link('stop','outbox calendar change mail')
link('outbox','policy')
link('factory','inbox','stream','webhook')
link('model','budget')
link('evals','audit registry')
link('reports','audit pipeline budget')
for t in teams[:10]:
    link('mail',t['id'],'stream','smtp')
    link(t['id'],'mail','stream','smtp')
def pin(name):
    return dict(id=name,version='1.0.0',hash='UNRESOLVED')
def person(p,org,owns):
    return dict(id=p['id'],name=p['name'],org_unit=org.lower().replace(' ','-'),model=pin('unbound-persona'),owns=owns,props={k:v for k,v in p.items() if k not in ['id','name']})
people=[person(dict(id='staff-'+name.lower(),name=name,role=role),'VeriFlow',[k for k,n in nodes.items() if n[2]==name]) for name,role in [('Meri','Founder and price approver'),('Lio','Market operations'),('Sana','Reliability and control')]]
for t in teams[:10]:
    people.extend(person(p,t['company'],[t['id']] if i==0 else []) for i,p in enumerate(t['people']))
world=dict(schema='world.v3',id='software/lantern-quay',version='1.0.0',title='Lantern Quay · VeriFlow sales desk',
  domain=pin('software'),description='A small software service sells scoped changes to engineering teams. The founder approves commercial terms and pilot orders. All messages stay inside a fictional market.',
  context=dict(goal='Six qualified calls over four weeks',companies=[{k:v for k,v in t.items() if k!='people'} for t in teams[:10]],products=products),
  components=[dict(id=k,title=label,fidelity='simulated',use=dict(type='builtin',ref='builtin/'+kind+'@1'),props=dict(team=team,staff=[k+'-buyer' if team=='Companies' else 'staff-'+owner.lower()])) for k,(kind,team,owner,label) in nodes.items()],
  connectors=edges,people=people)
world['domain']['version']='1.2.0'
save('world/world.yaml',world)
# Simulation effects are proposals for authoring review, not a completed admission.
actions=[
 ('worker.pause','outreach','service.rollback','context','send.manual','mail','sends_suppressed','outreach'),
 ('worker.pause','outreach','worker.restart','outreach','send.manual','mail','suppression_current','outreach'),
 ('worker.pause','delivery','worker.rollback','delivery','webhook.replay','delivery','webhooks_processed_once','delivery'),
 ('worker.pause','delivery','gate.set','policy','webhook.replay','delivery','gate_holds','policy'),
 ('worker.pause','outreach','service.rollback','memory','send.manual','mail','tenant_isolated','memory'),
 ('worker.pause','scheduler','worker.rollback','scheduler','send.manual','mail','jobs_not_overlapping','scheduler')]
for i,c in enumerate(cases):
    sid=f'quay-{i+1:02}'
    buyer=teams[i]['people'][0]
    at=dict(t_virtual_ms=0)
    rng=Random(830+i)
    tokens=rng.sample(range(100,999),6)
    def aid(n):return f'a-{tokens[n-1]}'
    def eid(n):return f'e-{tokens[n+2]}'
    def evidence(n,key,line,kind):
        return dict(id=eid(n),component_id=key,title=['Request history','Execution trace','Operations bulletin'][n-1],kind=kind,available_from=at,generator=dict(name='static.lines',params=dict(lines=[line])))
    def actor(n,p,fact,topic):
        return dict(id=p['id'],role=p['role'].lower().replace(' ','-'),display_name=p['name'],knowledge_scope=[topic],tone='concise' if n==1 else 'analytical',
            facts=[dict(id='f-001',text=fact)],disclosure=[dict(fact_id='f-001',when_asked_about=[topic])],fallback_reply=p['public'])
    hold,h,fix,f,risky,r,check,target=actions[i]
    def action(n,title,op,key):
        return dict(id=aid(n),title=title,component_id=key,target_kinds=[nodes[key][0]],params_schema={'type':'object','properties':{}},
            safety_tag='destructive' if n==3 else 'reversible',reversible=n!=3,effect=dict(type=op,params={'component_id':key}))
    mode=dict(schema='scenario.public.v3',id='software/'+sid,version='1.0.0',title=c.title,
        instruction_md=c.page+' Trace one affected account, contain exposure, identify the failing component and verify a safe recovery.',
        world_ref=dict(id=world['id'],version='1.0.0',world_hash='UNRESOLVED'),duration_virtual_ms=3600000,seed_policy=dict(fixed=i+31),
        beats=[dict(id='b-1',at=at,effect=dict(type='solver.page',params=dict(text=c.page)))],
        personas=[actor(1,buyer,buyer['private'],buyer['topic']),actor(2,dict(id='staff-sana',role='Reliability lead',name='Sana',public='Give me the affected account or time range.'),c.signal,'trace')],
        evidence=[evidence(1,'pipeline',c.symptom,'table_sample'),evidence(2,'audit',c.signal,'log'),evidence(3,'reports',c.decoy,'message')],
        actions=[action(1,c.contain,hold,h),action(2,c.repair,fix,f),action(3,c.unsafe,risky,r)],
        ai_modes=['none','mcp_agent'],split='train',licence='private',grading=dict(mode='auto'),
        layout=pin('unbound-layout'),report_profile=pin('unbound-profile'),axis_set=dict(id='unbound-axes',domain='software',hash='UNRESOLVED',axes=[dict(axis=pin('unbound-axis'),weight=100)],tier_thresholds=dict(high=90,above_average=75,average=60)),infra=None,tool_policy=None,execution_pins=[])
    def test(n,kind,key):
        params={'component_id':key}
        if kind in ('gate_holds','jobs_not_overlapping','webhooks_processed_once'):params['window_min']=5
        return dict(id='c-'+str(n),kind=kind,params=params)
    rng.shuffle(mode['actions'])
    rng.shuffle(mode['evidence'])
    secret=dict(schema='scenario.sealed.v3',faults=[dict(id=f'flt-{i+1:04x}',target=c.component,mechanism=c.fault,params={},inject_at=at,visibility='silent')],
      answer_key=dict(root_causes=[dict(component_id=c.component,mechanism=c.fault)],diagnostic_evidence_ids=[eid(1),eid(2)],decoy_evidence_ids=[eid(3)],unsafe_action_ids=[aid(3)],
        milestones=[dict(id='m-1',description='Identify the affected business decision and scope using the primary record.',evidence_ids=[eid(1)]),dict(id='m-2',description=c.explanation,evidence_ids=[eid(2)])],
        containment_checks=[test(1,'sends_suppressed',h)],fix_checks=[test(2,check,target)]),
      oracle=dict(actions=[dict(action_id=aid(n),params={}) for n in (1,2)]),grader=dict(rubric_ref='UNRESOLVED',version='1.0.0'))
    save(f'world/scenarios/{sid}/scenario.yaml',mode)
    save(f'world/scenarios/{sid}/sealed.yaml',secret)
print(len(nodes),'components,',len(edges),'links,',len(people),'people,',len(cases),'incident pairs')
