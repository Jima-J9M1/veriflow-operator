// Read only. Validate recorded tool inputs against the saved sandbox catalogue.
// Never print arguments, values, customer text or validation payloads.
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
const sdk=createRequire(new URL('../../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/package.json',import.meta.url))
const Ajv=sdk('ajv')
const validator=new Ajv({strict:false})
const folder=new URL('../traces/swan/state/',import.meta.url)
const read=file=>readFileSync(new URL(file,folder),'utf8')
const schemas=new Map(JSON.parse(read('tools.json')).map(t=>[t.name,validator.compile(t.inputSchema)]))
const run=process.argv[2]
if(!run)throw Error('Provide the rehearsal run ID')
const report={checked:0,missingArguments:0,issues:[]}
for(const line of read('market.jsonl').split('\n').filter(Boolean)){
 const entry=JSON.parse(line)
 if(entry.run!==run||!entry.name)continue
 if(!entry.args){report.missingArguments++;continue}
 const check=schemas.get(entry.name)
 report.checked++
 if(!check?.(entry.args))report.issues.push({tool:entry.name,keywords:check?.errors.map(e=>e.keyword)??['unknown tool']})
}
console.log(JSON.stringify(report))
if(!report.checked||report.issues.length)process.exitCode=1
