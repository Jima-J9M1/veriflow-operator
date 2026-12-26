// The relay owns these objects in memory. No world secrets go to the desk.
import {setTimeout as sleep} from 'node:timers/promises'
import {createRequire} from 'node:module'
const sdk=createRequire(new URL('../../2026-12-14-trp2-week-2-the-verified-delivery-harness/harness/package.json',import.meta.url))
const {Client}=sdk('@modelcontextprotocol/sdk/client/index.js')
const {StreamableHTTPClientTransport}=sdk('@modelcontextprotocol/sdk/client/streamableHttp.js')

export class WorldClient {
  #client
  #cancel=new AbortController()
  #expiry
  #timer
  #timeout
  #allowed
  #tools=new Map()
  #catalog=[]
  constructor(world,{localOrigin,allowed=[],practice=false,onDiscoveryFailure}={}){
    this.#timeout=practice?15000:5000
    const url=new URL(world.mcp_url)
    const local=localOrigin && url.origin===localOrigin && url.hostname==='127.0.0.1' && url.protocol==='http:'
    const trusted=['https://simhours.10academy.org','https://swan.10academy.org'].includes(url.origin)
    if((!local&&!trusted)||url.username||url.password||url.hash)throw Error('Untrusted world endpoint')
    this.#expiry=Date.parse(world.expires_at)
    const token=world.operator_token
    if(!Number.isFinite(this.#expiry)||this.#expiry<=Date.now()||typeof token!=='string'||!/^\S+$/.test(token))
      throw Error('Invalid world credentials')
    this.#allowed=new Set(allowed)
    this.#timer=setTimeout(()=>this.stop(),Math.min(this.#expiry-Date.now(),2147483647))
    this.#timer.unref()
    this.ready=this.#connect(url,token,practice?[2000,4000,8000,15000,30000]:[],onDiscoveryFailure)
    this.ready.catch(()=>this.stop())
  }
  // Retry only the handshake and read-only catalogue. Never replay a tool write here.
  async #connect(url,token,delays,report){
    for(let attempt=0;;attempt++){
      this.#check()
      const controller=new AbortController()
      let stage='initialize',status,network=false
      this.#client=new Client({name:'veriflow-operator',version:'1.0.0'})
      const transport=new StreamableHTTPClientTransport(url,{
        fetch:async(input,init={})=>{
          this.#check()
          if(new URL(input.url??input).href!==url.href)throw Error('Unexpected destination')
          const headers=new Headers(init.headers)
          headers.set('Authorization','Bearer '+token)
          const signal=AbortSignal.any([this.#cancel.signal,controller.signal,init.signal].filter(Boolean))
          try{
            const response=await fetch(input,{...init,headers,signal,redirect:'error'})
            if(init.method==='POST'&&!response.ok)status=response.status
            return response
          }catch(error){
            if(init.method==='POST'&&error.cause?.message!=='unexpected redirect')network=true
            throw error
          }
        }
      })
      try{
        await this.#client.connect(transport,{timeout:this.#timeout})
        stage='tools/list'
        return await this.#discover()
      }catch(error){
        controller.abort()
        this.#client.close().catch(()=>{})
        this.#tools.clear()
        this.#catalog=[]
        this.#check()
        const transient=status!=null?[408,425,429,500,502,503,504].includes(status):
          network||[-32000,-32001].includes(error.code)||['TimeoutError','AbortError'].includes(error.name)
        const delay=delays[attempt]
        const retry=transient&&delay!=null&&Date.now()+delay<this.#expiry
        report?.({stage,attempt:attempt+1,status:status??null,transient,retry})
        if(!retry)throw error
        await sleep(delay,undefined,{signal:this.#cancel.signal})
      }
    }
  }
  #check(){
    if(this.#cancel.signal.aborted||Date.now()>=this.#expiry)throw Error('Session stopped or expired')
  }
  async #discover(){
    let cursor
    for(let page=0;page<20;page++){
      this.#check()
      const result=await this.#client.listTools({cursor},{timeout:this.#timeout})
      this.#check()
      for(const tool of result.tools){
        this.#tools.set(tool.name,tool.inputSchema)
        this.#catalog.push({name:tool.name,description:tool.description,inputSchema:tool.inputSchema})
      }
      cursor=result.nextCursor
      if(!cursor)return Array.from(this.#tools.keys())
    }
    throw Error('Tool catalogue exceeded discovery limit')
  }
  schemas(){return structuredClone(this.#catalog)}
  async call(name,args){
    this.#check()
    await this.ready
    this.#check()
    if(!this.#allowed.has(name)||!this.#tools.has(name))throw Error('Unmapped world tool')
    const result=await this.#client.callTool({name,arguments:args},undefined,{timeout:name==='ask_person'?45000:this.#timeout,signal:this.#cancel.signal})
    this.#check()
    if(result.isError){
      let error=result.structuredContent
      if(!error&&result.content?.[0]?.type==='text'){
        try{error=JSON.parse(result.content[0].text)}catch{}
      }
      const detail=error?.error?.code??error?.code??error?.data?.error?.code??
        error?.data?.response?.error??error?.error??error?.data?.error
      const known=['owner_decision_required','not_found','persona_not_found','unknown_persona','invalid_params','permission_denied',
        'service_unavailable','rate_limited','unauthorized','invalid_persona','invalid_request']
      throw Object.assign(Error('World operation rejected'),{code:known.includes(detail)?detail:'tool_rejected'})
    }
    return result.structuredContent??result.content
  }
  stop(){
    if(this.#cancel.signal.aborted)return
    this.#cancel.abort()
    clearTimeout(this.#timer)
    this.#tools.clear()
    this.#client.close().catch(()=>{})
  }
}
