const fs=require('node:fs'), path=require('node:path'), Ajv=require('ajv/dist/2020')
process.chdir(path.resolve(__dirname,'..'))
const ajv=new Ajv({strict:false,allErrors:true})
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
const assert=require('node:assert/strict')
for (const [key,file] of Object.entries({agents:'journey/agents.json',products:'market/products.json',owner:'market/owner.json'})) {
  const valid=ajv.compile(read('schemas/'+key+'.json'))
  const entry=read(file)
  if(!valid(entry)) throw Error(JSON.stringify(valid.errors))
  if(key==='agents') {
    for (const target of Object.values(entry.lead.routes)) assert(entry[target])
    const extra={...entry,secondExaminer:{...entry.research,version:2}}
    assert(valid(extra))
    assert(!valid({...entry,unsafe:{...entry.research,tools:['send_money']}}))
  }
  if(key==='products'){
    assert(valid({...entry,third:{...entry.review,title:'Extra checklist'}}))
    assert(!valid({...entry,invalid:{...entry.review,price:-1}}))
  }
  if(key==='owner'){
    assert(entry.normal<=entry.maximum)
    assert.equal(new Set(entry.rules.map(r=>r.id)).size,entry.rules.length)
    for(const id of Object.values(entry.effects))assert(entry.rules.some(r=>r.id===id))
    for(const r of entry.rules)assert.equal(r.owner,entry.owner)
    assert(!valid({...entry,contact_limit:-1}))
  }
  console.log('Validated',key,file)
}
