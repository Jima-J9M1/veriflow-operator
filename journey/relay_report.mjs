// Summarize locally observed availability. A healthy poll does not guarantee
// that every remote delivery reached this process.
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

export function summarize(rows,now=Date.now(),windowMs=180000){
  const recent=rows.filter(r=>Date.parse(r.at)>=now-windowMs&&Date.parse(r.at)<=now)
  const polls=recent.filter(r=>r.event==='poll')
  const last=polls.at(-1)
  const age=last?now-Date.parse(last.at):null
  const gap=polls.reduce((max,r)=>Math.max(max,r.gap_ms),0)
  const count=key=>recent.filter(r=>r.event===key).length
  const issues=[]
  if(!polls.length||Date.parse(polls[0].at)>now-windowMs+10000)issues.push('incomplete observation window')
  if(age==null||age>10000)issues.push('no recent poll')
  if(gap>10000)issues.push('long polling gap')
  for(const event of ['interrupted','reply_expired','ack_failed','reply_retry'])if(count(event))issues.push(event)
  return {window_seconds:windowMs/1000,polls:polls.length,last_poll_age_ms:age,
    max_poll_gap_ms:gap,interruptions:count('interrupted'),replies:count('reply_sent'),
    expired:count('reply_expired'),stable:!issues.length,issues}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const rows=readFileSync(new URL('../traces/swan/state/relay.jsonl',import.meta.url),'utf8')
    .split('\n').filter(Boolean).map(line=>JSON.parse(line))
  console.log(JSON.stringify(summarize(rows),null,2))
}
