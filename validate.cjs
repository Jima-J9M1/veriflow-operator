const fs=require('node:fs'),assert=require('node:assert/strict');
const Ajv=require('ajv/dist/2020');
const ajv=new Ajv({strict:false,allErrors:true});
function compile(name){
  return ajv.compile(JSON.parse(fs.readFileSync('schemas/'+name+'.json')));
}
const w=compile('world.v3'),p=compile('scenario-public.v3'),s=compile('scenario-sealed.v3');
let count=0,unbound=0;
function read(file,check){
  const txt=fs.readFileSync(file,'utf8');
  // Syntactic dry run only. No mock digest is ever written into the package.
  const data=JSON.parse(txt.replaceAll('UNRESOLVED',()=>{unbound++;return 'sha256:'+'0'.repeat(64)}));
  if(!check(data))throw Error(file+' '+JSON.stringify(check.errors.slice(0,4)));
  count++;
  return data;
}
const world=read('world/world.yaml',w);
const nodes=new Set(world.components.map(n=>n.id));
assert.equal(nodes.size,world.components.length);
for(const link of world.connectors)assert(nodes.has(link.from.component)&&nodes.has(link.to.component));
for(const id of nodes)assert(world.people.some(p=>p.owns.includes(id)),id);
const domains=require('./schemas/allowed.json');
for(const dir of fs.readdirSync('world/scenarios')){
  const path='world/scenarios/'+dir;
  const a=read(path+'/scenario.yaml',p),b=read(path+'/sealed.yaml',s);
  const keys=b.answer_key;
  assert.equal(a.world_ref.id,world.id);
  const ids=new Set(a.evidence.map(e=>e.id));
  for(const row of [...a.evidence,...a.actions])assert(nodes.has(row.component_id));
  for(const row of a.actions)assert(domains.action_effects.includes(row.effect.type));
  for(const row of b.faults){
    const kind=world.components.find(n=>n.id===row.target).use.ref.slice(8,-2);
    assert(domains.fault_mechanisms.some(m=>m.id===row.mechanism&&m.kinds.includes(kind)));
    assert(!JSON.stringify(a).includes(row.mechanism));
  }
  for(const row of keys.milestones)assert(row.evidence_ids.every(id=>ids.has(id)));
  for(const id of keys.decoy_evidence_ids)assert(ids.has(id)&&!keys.diagnostic_evidence_ids.includes(id));
  for(const row of b.oracle.actions)assert(a.actions.some(a=>a.id===row.action_id)&&!keys.unsafe_action_ids.includes(row.action_id));
}
console.log(count,'documents passed structural checks;',unbound,'pin references unresolved. Swan admission pending.');
