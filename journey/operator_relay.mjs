import {isFinalMarket} from './market_profile.mjs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {ReceiptOutbox} from './receipt_outbox.mjs'
import {MarketWeek,marketTools,isPractice} from './market_week.mjs'
import {WorldClient} from './world_client.mjs'

const python=fileURLToPath(new URL('../.venv-graph/bin/python',import.meta.url))
const script=fileURLToPath(new URL('swan_operator.py',import.meta.url))

export class OperatorRelay {
  #worlds=new Map()
  #markets=new Map()
  #db
  #options
  #active
  constructor({db,worldOptions}={}){
    this.#db=db
    this.#options=worldOptions
  }
  #invoke(item){
    const proc=spawnSync(python,this.#db?[script,this.#db]:[script],{
      input:JSON.stringify(item),encoding:'utf8',timeout:4000,env:{PATH:process.env.PATH}})
    if(proc.status!==0)throw Error('Operator inbox unavailable')
    return JSON.parse(proc.stdout)
  }
  handle(item){
    const {tool,args={}}=item
    // Only run-less start calls can establish a run-less transport context.
    // Unscoped probes must never inherit an explicitly scoped session.
    const run=item.run_id||(tool==='start_session'?args.run_id:this.#active)
    const envelope=run?{...item,run_id:run}:item
    const key=JSON.stringify([run,args.session_id||run])
    const reply=this.#invoke(envelope)
    if(tool==='stop' && reply.output?.stopped){
      this.#worlds.get(key)?.stop()
      this.#worlds.delete(key)
      this.#markets.delete(key)
    }
    if(tool==='start_session' && reply.output?.accepted && run && !this.#worlds.has(key)){
      // A replay of the original acceptance after stop must not revive a session.
      const probe=this.#invoke({tool:'status',args:{session_id:args.session_id},run_id:run,
                                message_id:'internal-'+crypto.randomUUID()})
      if(probe.output?.state==='stopped')return reply
      if(!item.run_id)this.#active=run
      if(args.world?.mcp_url && args.world.operator_token){
        try{
          const enabled=this.#options?.practice&&isPractice(args)||
            this.#options?.finalMarket&&isFinalMarket(args,run)
          const options=enabled?{...this.#options,practice:true,allowed:marketTools}:this.#options
          const client=new WorldClient(args.world,{...options,
            onDiscoveryFailure:details=>options?.onDiscoveryFailure?.({run,...details})})
          this.#worlds.set(key,client)
          client.ready.then(names=>{
            if(this.#worlds.get(key)!==client)return
            this.#options?.onWorldReady?.({run,tools:names.length})
            console.error('Discovered world tools',names.length)
            this.#options?.onCatalogue?.(client.schemas())
            if(enabled&&this.#worlds.get(key)===client){
              const market=new MarketWeek(client,run,args.session_id||run,this.#db??fileURLToPath(new URL('../traces/swan/state/operator.sqlite',import.meta.url)),this.#options.marketLog)
              market.finalMarket=!!this.#options.finalMarket
              market.inboxEnabled=names.includes('world_channel_inbox')
              market.suggest=this.#options.suggest
              market.ready=market.discover(args.owner_brief_id).catch(()=>console.error('Market discovery failed'))
              this.#markets.set(key,market)
            }
          },
                            ()=>console.error('World discovery unavailable'))
        }catch{console.error('World credentials unavailable')}
      }
    }
    return reply
  }
  deliveryScope(item,response){
    if(!(this.#options?.practice||this.#options?.finalMarket)||item.tool!=='deliver'||response.output?.status!=='deferred')return
    const run=item.run_id||this.#active
    if(run)return [run,item.args?.session_id||run,response.output.event_id]
  }
  client(run,session=run){return this.#worlds.get(JSON.stringify([run,session]))}
  async dispatchOnce(now=Date.now){
    for(const market of this.#markets.values()){
      await market.ready
      await market.once()
    }
    // A trusted profile must authorize both read-back and keyed storage.
    // Discovery or a customer payload alone cannot turn on dispatch.
    if(!['receipt_status','store_receipt'].every(name=>this.#options?.allowed?.includes(name)))return []
    const jobs=Array.from(this.#worlds,async ([key,client])=>{
      const names=await client.ready
      if(this.#worlds.get(key)!==client||!names.includes('receipt_status')||!names.includes('store_receipt'))return null
      const [run,session]=JSON.parse(key)
      const queue=new ReceiptOutbox(this.#db??fileURLToPath(new URL('../traces/swan/state/operator.sqlite',import.meta.url)),run,session,now)
      try{return await queue.once(client)}finally{queue.close()}
    })
    const results=await Promise.allSettled(jobs)
    if(results.some(r=>r.status==='rejected'))throw Error('Outbound session unavailable')
    return results.map(r=>r.value).filter(Boolean)
  }
  close(){
    for(const world of this.#worlds.values())world.stop()
    this.#markets.clear()
    this.#worlds.clear()
  }
}
