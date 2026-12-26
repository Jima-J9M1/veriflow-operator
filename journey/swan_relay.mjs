import {marketAnswer} from './market_reply.mjs'
import {freeSuggestion} from './market_graph.mjs'
import {RelayReplies,listen} from './relay_delivery.mjs'
import {appendFileSync,readFileSync,statSync,writeFileSync} from 'node:fs'
import {parseEnv} from 'node:util'
import {OperatorRelay} from './operator_relay.mjs'
import {supervise} from './worker_supervisor.mjs'
import {setTimeout as sleep} from 'node:timers/promises'
import {fileURLToPath} from 'node:url'
import {createRealRelayConnection} from '../../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/dist/relay/realRelayConnection.js'

const env=new URL('../.env',import.meta.url)
if(statSync(env).mode & 0o077)throw Error('Restrict .env to owner access')
const {SWAN_RELAY_URL:relayUrl,SWAN_RELAY_KEY:relayKey}=parseEnv(readFileSync(env,'utf8'))
if(relayUrl!=='https://simhours.10academy.org/api/mcp/relay'||!relayKey?.startsWith('swrelay.v1.'))throw Error('Check relay configuration')
const practice=process.argv.includes('--practice-market')
const finalMarket=process.argv.includes('--market-final')
if(practice&&finalMarket)throw Error('Select one market profile')
const operator=new OperatorRelay({worldOptions:{practice,finalMarket,
  onDiscoveryFailure:details=>log({event:'world_discovery_failed',...details}),
  onWorldReady:details=>log({event:'world_catalogue_ready',...details}),
  suggest:(practice||finalMarket)&&!process.argv.includes('--offline-planner')?freeSuggestion:null,marketLog:new URL('../traces/swan/state/market.jsonl',import.meta.url),onCatalogue(schemas){
  try{
    writeFileSync(new URL('../traces/swan/state/tools.json',import.meta.url),JSON.stringify(schemas),{mode:0o600})
  }catch{console.error('Unable to record world tool definitions')}
}}})
const shutdown=new AbortController()
let stopping=false
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{stopping=true;shutdown.abort();operator.close()})
// Drain persisted messages separately from the relay's acknowledgement deadline.
const python=fileURLToPath(new URL('../.venv-graph/bin/python',import.meta.url))
const workerScript=fileURLToPath(new URL('swan_worker.py',import.meta.url))
const worker=supervise(python,workerScript,shutdown.signal,{practice,finalMarket})
const sender=(async()=>{
 while(!stopping){
  try{await operator.dispatchOnce()}catch{console.error('Outbound queue unavailable')}
  if(!stopping)await sleep(500)
 }
})()
const state=new URL('../traces/swan/state/',import.meta.url)
const replies=new RelayReplies(fileURLToPath(new URL('relay.sqlite',state)),Date.now,
  (practice||finalMarket)?(...args)=>marketAnswer(fileURLToPath(new URL('operator.sqlite',state)),...args,finalMarket):undefined)
function log(event){
  const line=JSON.stringify({at:new Date().toISOString(),...event})
  if(event.event!=='poll'||event.tool||event.gap_ms>10000)console.log(line)
  try{appendFileSync(new URL('relay.jsonl',state),line+'\n',{mode:0o600})}
  catch{console.error('Relay telemetry unavailable')}
}
await listen({connect:()=>createRealRelayConnection({relayUrl,relayKey}),operator,
              replies,signal:shutdown.signal,log})
replies.close()
await Promise.all([worker,sender])
operator.close()
